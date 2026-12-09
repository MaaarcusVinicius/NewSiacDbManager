# Ambiente e desenvolvimento

## Ambiente Windows

Instale:

1. Node.js 24.x e npm.
2. Rust 1.94 ou posterior, alvo `x86_64-pc-windows-msvc`, componentes
   `rustfmt` e `clippy` (SQLx 0.9 requer Rust 1.94).
3. Visual Studio 2026 Community/Build Tools com **Desktop development with
   C++**, MSVC x64/x86 e Windows 11 SDK.
4. Microsoft Edge WebView2 Runtime.
5. Oracle Client/Instant Client 19c+ no `PATH`; o adapter OCI/ODPI-C usa os
   parâmetros Easy Connect de timeout suportados pelo Oracle Net 19c.

Confirme em um terminal novo:

```powershell
node --version
npm --version
rustc --version
cargo --version
rustup show
```

No Developer PowerShell do Visual Studio, confirme `cl.exe` e o SDK:

```powershell
where.exe cl
Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\Include" -Directory
```

No ambiente usado nesta etapa, `cl.exe`, `link.exe`, `rc.exe` e o Windows SDK
10.0.26100.0 estão disponíveis e foram usados nos testes Rust. Uma tentativa
anterior de reparar o Visual Studio falhou na validação SHA-256; não repita a
instalação nem limpe o cache do instalador sem resolver essa integridade. Em uma
máquina sem MSVC/SDK, instale o workload C++ do Visual Studio em uma sessão
administradora.

## Instalação do projeto

```powershell
npm ci
```

`package-lock.json` fixa a árvore JavaScript. Cargo gera e mantém
`src-tauri/Cargo.lock` ao resolver as crates.

## Executar

Aplicativo desktop em modo desenvolvimento:

```powershell
npm run tauri:dev
```

Execute os comandos Tauri em um **Developer PowerShell for Visual Studio** (ou
em um shell em que `cl.exe`, `link.exe` e o Windows SDK estejam configurados).

Servidor Vite isolado, apenas para trabalhar na apresentação:

```powershell
npm run dev
```

O servidor Vite não é o produto nem um serviço web de produção.

## Qualidade

```powershell
npm run typecheck
npm run lint
npm run test:run
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --all-targets --all-features
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --all-features -- -D warnings
```

As senhas de conexões Oracle salvas são protegidas por DPAPI e vinculadas ao
perfil Windows atual. Copiar o SQLite para outra conta/computador não transfere
as credenciais recuperáveis. Os testes DPAPI usam apenas uma senha fixture e não
acessam o Oracle real:

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --lib secret_protection
```

Teste nativo Tauri/WebView2 (Selenium + `tauri-driver`):

```powershell
npm run test:e2e
```

Esse script compila primeiro a aplicação desktop, verifica a assinatura do
EdgeDriver oficial correspondente ao Edge instalado e executa o teste Selenium.
Rust, MSVC, Windows SDK, WebView2 e `tauri-driver` devem estar disponíveis.

Teste de integração Oracle (read-only; exige uma conta de teste autorizada):

```powershell
$env:SIAC_ORACLE_USER = Read-Host "Oracle user"
$secret = Read-Host "Oracle password" -AsSecureString
$env:SIAC_ORACLE_PASSWORD = [Net.NetworkCredential]::new("", $secret).Password
$env:SIAC_ORACLE_SERVER_IP = Read-Host "Oracle server IPv4"
try {
  cargo test --manifest-path src-tauri/Cargo.toml --test oracle_read_only -- --ignored --nocapture
  if ($LASTEXITCODE -ne 0) { throw "Oracle read-only test failed." }
} finally {
  Remove-Item Env:SIAC_ORACLE_USER, Env:SIAC_ORACLE_PASSWORD, Env:SIAC_ORACLE_SERVER_IP -ErrorAction SilentlyContinue
  $secret.Dispose()
}
```

O teste recebe apenas o IPv4 do servidor; a porta `1521` e o serviço `ORCL` são
fixos no backend. Lê no máximo 50 linhas, não grava dados e não imprime os valores
dos produtos. Credenciais são mantidas somente no ambiente do processo durante o
teste; não as salve em `.env`, arquivos versionados ou logs.

## Backup e restauração

- Uso pessoal: não há verificação prévia (POC) por ferramenta. A execução de `exp/imp/expdp/impdp` exige apenas Oracle Client/binários instalados e encontrados no `PATH`; cada utilitário descoberto é usado diretamente.
- O runner exige banner + prompt exatos antes de enviar a senha e trata os formatos reais observados nos utilitários (Oracle 19.3): clássico pede `Password: `; Data Pump pede `Username: ` → `Password: ` (após `UDE-00002`/`UDI-00002` para credencial inválida), com segredo não ecoado e `ORA-01017` preservado.
- Streams reais: banner, erros e prompt `Username: ` saem no **stderr**; apenas `Password: ` sai no **stdout**. Os dois readers do runner compartilham flags de banner/prompts precoces para montar a sequência completa entre streams, e um novo `Username:` após a senha enviada é tratado como loop de falha de autenticação (falha imediata com o `ORA-` preservado, sem travar até o timeout de execução).
- Antes de iniciar qualquer job, a UI pede confirmação com o comando exato montado pelo backend (`preview_backup_restore_command`, mesmo builder da execução); a senha nunca aparece no preview.


## Compilação e distribuição

```powershell
npm run tauri:app
npm run tauri:build
```

`tauri:app` gera o executável sem empacotar instalador. `tauri:build` gera o
instalador NSIS. O instalador fica sem assinatura até que a organização forneça
um certificado de assinatura de código.

## Referências oficiais consultadas

- [Pré-requisitos Tauri para Windows](https://v2.tauri.app/start/prerequisites/)
- [Instalação de Rust e Cargo](https://doc.rust-lang.org/book/ch01-01-installation.html)
- [Parâmetros do instalador do Visual Studio](https://learn.microsoft.com/en-us/visualstudio/install/use-command-line-parameters-to-install-visual-studio)
- [Guia de início do Vite](https://vite.dev/guide/)
- [Tailwind CSS com Vite](https://tailwindcss.com/docs/installation/using-vite)
- [shadcn/ui com Vite](https://ui.shadcn.com/docs/installation/vite)
- [SQLx SQLite](https://docs.rs/sqlx/0.9.1/sqlx/sqlite/)
- [Capabilities do Tauri](https://v2.tauri.app/security/capabilities/)
- [CSP do Tauri](https://v2.tauri.app/security/csp/)
- [Testes WebDriver para Tauri](https://v2.tauri.app/develop/tests/webdriver/)
