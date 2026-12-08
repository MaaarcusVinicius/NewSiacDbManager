use thiserror::Error;
use zeroize::Zeroizing;

use crate::application::saved_oracle_connections::{
    CredentialProtectionError, SavedCredentialProtector,
};

#[derive(Debug, Error, PartialEq, Eq)]
pub enum SecretProtectionError {
    #[error("Windows credential protection is unavailable")]
    UnsupportedPlatform,
    #[error("secret is empty or too large")]
    InvalidSecretLength,
    #[error("secret protection failed")]
    ProtectFailed,
    #[error("saved credential cannot be decrypted")]
    UnprotectFailed,
}

#[cfg(windows)]
mod windows {
    use std::{mem::zeroed, ptr, slice};

    use windows_sys::Win32::{
        Foundation::{HLOCAL, LocalFree},
        Security::Cryptography::{
            CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
        },
    };
    use zeroize::Zeroizing;

    use super::SecretProtectionError;

    fn input_blob(secret: &[u8]) -> Result<CRYPT_INTEGER_BLOB, SecretProtectionError> {
        let length =
            u32::try_from(secret.len()).map_err(|_| SecretProtectionError::InvalidSecretLength)?;

        if length == 0 {
            return Err(SecretProtectionError::InvalidSecretLength);
        }

        Ok(CRYPT_INTEGER_BLOB {
            cbData: length,
            pbData: secret.as_ptr().cast_mut(),
        })
    }

    unsafe fn free_blob(blob: &mut CRYPT_INTEGER_BLOB, clear: bool) {
        if blob.pbData.is_null() {
            return;
        }

        if clear && blob.cbData > 0 {
            unsafe { ptr::write_bytes(blob.pbData, 0, blob.cbData as usize) };
        }

        unsafe {
            LocalFree(blob.pbData.cast::<core::ffi::c_void>() as HLOCAL);
        }
        blob.pbData = ptr::null_mut();
        blob.cbData = 0;
    }

    pub(super) fn protect_secret(secret: &[u8]) -> Result<Vec<u8>, SecretProtectionError> {
        let input = input_blob(secret)?;
        let mut output: CRYPT_INTEGER_BLOB = unsafe { zeroed() };
        let success = unsafe {
            CryptProtectData(
                &input,
                ptr::null(),
                ptr::null(),
                ptr::null(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };

        if success == 0 || output.pbData.is_null() || output.cbData == 0 {
            unsafe { free_blob(&mut output, false) };
            return Err(SecretProtectionError::ProtectFailed);
        }

        let ciphertext =
            unsafe { slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
        unsafe { free_blob(&mut output, false) };
        Ok(ciphertext)
    }

    pub(super) fn unprotect_secret(
        ciphertext: &[u8],
    ) -> Result<Zeroizing<Vec<u8>>, SecretProtectionError> {
        let input = input_blob(ciphertext).map_err(|_| SecretProtectionError::UnprotectFailed)?;
        let mut output: CRYPT_INTEGER_BLOB = unsafe { zeroed() };
        let success = unsafe {
            CryptUnprotectData(
                &input,
                ptr::null_mut(),
                ptr::null(),
                ptr::null(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };

        if success == 0 || output.pbData.is_null() || output.cbData == 0 {
            unsafe { free_blob(&mut output, true) };
            return Err(SecretProtectionError::UnprotectFailed);
        }

        let plaintext = Zeroizing::new(unsafe {
            slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec()
        });
        unsafe { free_blob(&mut output, true) };
        Ok(plaintext)
    }
}

#[cfg(windows)]
pub fn protect_secret(secret: &[u8]) -> Result<Vec<u8>, SecretProtectionError> {
    windows::protect_secret(secret)
}

#[cfg(windows)]
pub fn unprotect_secret(ciphertext: &[u8]) -> Result<Zeroizing<Vec<u8>>, SecretProtectionError> {
    windows::unprotect_secret(ciphertext)
}

#[cfg(not(windows))]
pub fn protect_secret(_secret: &[u8]) -> Result<Vec<u8>, SecretProtectionError> {
    Err(SecretProtectionError::UnsupportedPlatform)
}

#[cfg(not(windows))]
pub fn unprotect_secret(_ciphertext: &[u8]) -> Result<Zeroizing<Vec<u8>>, SecretProtectionError> {
    Err(SecretProtectionError::UnsupportedPlatform)
}

#[derive(Clone, Copy, Debug, Default)]
pub struct WindowsDpapiProtector;

impl SavedCredentialProtector for WindowsDpapiProtector {
    fn protect(&self, plaintext: &[u8]) -> Result<Vec<u8>, CredentialProtectionError> {
        protect_secret(plaintext).map_err(|_| CredentialProtectionError::Unavailable)
    }

    fn unprotect(
        &self,
        ciphertext: &[u8],
    ) -> Result<Zeroizing<Vec<u8>>, CredentialProtectionError> {
        unprotect_secret(ciphertext).map_err(|error| match error {
            SecretProtectionError::UnsupportedPlatform => CredentialProtectionError::Unavailable,
            _ => CredentialProtectionError::CannotUnprotect,
        })
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::{protect_secret, unprotect_secret};

    #[test]
    fn dpapi_round_trip_returns_original_secret() {
        let protected = protect_secret(b"test-oracle-password").expect("DPAPI protects bytes");

        assert_ne!(protected, b"test-oracle-password");
        assert_eq!(
            &*unprotect_secret(&protected).expect("DPAPI unprotects bytes"),
            b"test-oracle-password"
        );
    }

    #[test]
    fn rejects_malformed_ciphertext_without_plaintext_fallback() {
        assert!(unprotect_secret(b"not-a-dpapi-blob").is_err());
    }
}
