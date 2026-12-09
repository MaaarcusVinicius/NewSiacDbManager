//! Invariantes do módulo Agenda decididas em `NewAgenda/decisions.md` (D4):
//! compromissos profissionais e pessoais com horário livre (início/fim),
//! sem a grade fixa de slots da origem Delphi.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AppointmentKind {
    Professional,
    Personal,
}

impl AppointmentKind {
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "professional" => Some(Self::Professional),
            "personal" => Some(Self::Personal),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Professional => "professional",
            Self::Personal => "personal",
        }
    }
}

/// Normaliza um datetime recebido do frontend para `YYYY-MM-DDTHH:MM:SS`.
///
/// Aceita `YYYY-MM-DDTHH:MM` (o formato do `input[type=datetime-local]`) e
/// `YYYY-MM-DDTHH:MM:SS`. Retorna `None` para formato/data/hora inválidos.
/// A comparação lexicográfica dessas strings normalizadas é cronológica,
/// o que permite comparar e detectar sobreposição sem crate de datas.
pub fn normalize_datetime(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    if bytes.len() != 16 && bytes.len() != 19 {
        return None;
    }
    if bytes.get(4) != Some(&b'-')
        || bytes.get(7) != Some(&b'-')
        || bytes.get(10) != Some(&b'T')
        || bytes.get(13) != Some(&b':')
    {
        return None;
    }
    if bytes.len() == 19 && bytes.get(16) != Some(&b':') {
        return None;
    }
    let digits = |start: usize, len: usize| -> Option<u32> {
        value
            .get(start..start + len)?
            .parse::<u32>()
            .ok()
            .filter(|_| {
                value[start..start + len]
                    .bytes()
                    .all(|b| b.is_ascii_digit())
            })
    };
    let year = digits(0, 4)?;
    let month = digits(5, 2)?;
    let day = digits(8, 2)?;
    let hour = digits(11, 2)?;
    let minute = digits(14, 2)?;
    let second = if bytes.len() == 19 { digits(17, 2)? } else { 0 };
    if !(1..=12).contains(&month)
        || day < 1
        || day > days_in_month(year, month)
        || hour > 23
        || minute > 59
        || second > 59
    {
        return None;
    }
    Some(format!(
        "{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}"
    ))
}

fn days_in_month(year: u32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if (year.is_multiple_of(4) && !year.is_multiple_of(100))
            || year.is_multiple_of(400) =>
        {
            29
        }
        2 => 28,
        _ => 0,
    }
}

/// Sobreposição de intervalos `[start, end)`: intervalos que apenas se
/// encostam (`end` de um = `start` do outro) **não** se sobrepõem.
pub fn intervals_overlap(a_start: &str, a_end: &str, b_start: &str, b_end: &str) -> bool {
    a_start < b_end && b_start < a_end
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_datetime_local_value() {
        assert_eq!(
            normalize_datetime("2026-12-09T08:30"),
            Some("2026-12-09T08:30:00".to_owned())
        );
        assert_eq!(
            normalize_datetime("2026-12-09T08:30:45"),
            Some("2026-12-09T08:30:45".to_owned())
        );
    }

    #[test]
    fn rejects_invalid_datetimes() {
        assert_eq!(normalize_datetime("2026-02-31T08:30"), None);
        assert_eq!(normalize_datetime("2026-13-01T08:30"), None);
        assert_eq!(normalize_datetime("2026-12-09T24:00"), None);
        assert_eq!(normalize_datetime("2026-12-09 08:30"), None);
        assert_eq!(normalize_datetime("09/12/2026"), None);
        assert_eq!(normalize_datetime(""), None);
    }

    #[test]
    fn accepts_leap_day_only_in_leap_years() {
        assert!(normalize_datetime("2028-02-29T10:00").is_some());
        assert_eq!(normalize_datetime("2026-02-29T10:00"), None);
    }

    #[test]
    fn touching_intervals_do_not_overlap() {
        let a = ("2026-12-09T09:00:00", "2026-12-09T10:00:00");
        let b = ("2026-12-09T10:00:00", "2026-12-09T11:00:00");
        assert!(!intervals_overlap(a.0, a.1, b.0, b.1));
    }

    #[test]
    fn contained_and_partial_intervals_overlap() {
        assert!(intervals_overlap(
            "2026-12-09T09:00:00",
            "2026-12-09T12:00:00",
            "2026-12-09T10:00:00",
            "2026-12-09T11:00:00",
        ));
        assert!(intervals_overlap(
            "2026-12-09T09:00:00",
            "2026-12-09T10:00:00",
            "2026-12-09T09:30:00",
            "2026-12-09T10:30:00",
        ));
    }
}
