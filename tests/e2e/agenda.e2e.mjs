import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Builder, By, Capabilities, until } from "selenium-webdriver";

// TASK-015 (NewAgenda): cenário nativo principal da Agenda.
// Fluxo: abrir Agenda -> criar profissional -> criar cliente ->
// criar compromisso profissional e um pessoal -> conferir os dois na
// consulta unificada -> excluir um deles.
// Decisões prevalecentes: D1 (SQLite local isolado via NEW_SIAC_DATA_DIR
// do E2E — `tests/e2e/run.ps1` cria o perfil temporário), D4 (horário
// livre, profissional+pessoal juntos).
// Sem etapas de relatórios (D3) nem de conexão externa (D1).
// A senha do módulo (D2.1) é tratada de forma defensiva: se um perfil
// E2E pré-existente já tiver senha definida, o gate de desbloqueio é
// exercitado apenas quando a tela de bloqueio aparece; o caminho sob
// teste principal é o perfil limpo, que entra direto.

const projectRoot = fileURLToPath(new URL("../../", import.meta.url));
const targetDirectory =
  process.env.CARGO_TARGET_DIR ?? path.join(projectRoot, "src-tauri", "target");
const applicationPath = path.join(
  targetDirectory,
  "release",
  "new-siac-db-manager.exe",
);

let driver;
let tauriDriverProcess;
let tauriDriverError;

async function waitForTauriDriver(timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;

  while (Date.now() < deadline) {
    if (tauriDriverError) {
      throw new Error(`tauri-driver failed to start: ${tauriDriverError.message}`);
    }

    if (tauriDriverProcess.exitCode !== null) {
      throw new Error(
        `tauri-driver exited before becoming ready (code ${tauriDriverProcess.exitCode}).`,
      );
    }

    try {
      const response = await fetch("http://127.0.0.1:4444/status");
      if (response.ok) {
        const status = await response.json();
        if (status.value?.ready === true) {
          return;
        }
      }
    } catch (error) {
      lastError = error;
    }

    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  throw new Error(
    `tauri-driver did not become ready within ${timeoutMs}ms${
      lastError ? `: ${lastError.message}` : "."
    }`,
  );
}

async function bodyText() {
  const body = await driver.findElement(By.css("body"));
  return body.getText();
}

async function waitForBodyText(text, timeoutMs = 15_000) {
  try {
    await driver.wait(async () => (await bodyText()).includes(text), timeoutMs);
  } catch (error) {
    const snippet = (await bodyText()).replace(/\s+/g, " ").slice(0, 600);
    throw new Error(
      `Esperando texto "${text}" (timeout). Página atual (início): ${snippet}`,
    );
  }
}

async function waitForHeading(text, timeoutMs = 15_000) {
  return driver.wait(
    until.elementLocated(By.xpath(`//h1[normalize-space(.)='${text}']`)),
    timeoutMs,
  );
}

async function clickButtonByText(text) {
  const button = await driver.findElement(
    By.xpath(`//button[normalize-space(.)='${text}']`),
  );
  try {
    await button.click();
  } catch {
    // Em WebView2/desktop, o clique nativo pode ser interceptado por
    // overlays de layout (ex.: cabeçalho sobre o botão do hero). O clique
    // programático no elemento dispara o mesmo handler React.
    await driver.executeScript("arguments[0].click();", button);
  }
  return button;
}

async function fillById(id, value) {
  const input = await driver.findElement(By.id(id));
  await input.clear();
  await input.sendKeys(value);
  // Dispara input/change para o React (value/trackers) enxergar o valor.
  await driver.executeScript(
    "arguments[0].dispatchEvent(new Event('input', { bubbles: true })); arguments[0].dispatchEvent(new Event('change', { bubbles: true })); arguments[0].dispatchEvent(new Event('blur', { bubbles: true }));",
    input,
  );
  return input;
}

async function setSelectById(id, value) {
  const select = await driver.findElement(By.id(id));
  await driver.executeScript(
    `
      const el = arguments[0];
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
      setter.call(el, arguments[1]);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    `,
    select,
    value,
  );
  return select;
}

async function setDateInputById(id, value) {
  // Inputs type=date não aceitam sendKeys como texto único no Chromium;
  // define pelo setter nativo + eventos, como nos datetime-local.
  const input = await driver.findElement(By.id(id));
  await driver.executeScript(
    `
      const el = arguments[0];
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(el, arguments[1]);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    `,
    input,
    value,
  );
  const actual = await input.getAttribute("value");
  assert.equal(actual, value, `date #${id} deve refletir ${value}`);
  return input;
}

async function waitForAppointmentRow(text, timeoutMs = 15_000) {
  // Espera a linha dentro da grade (não basta o texto existir no corpo:
  // os <select> de filtro também listam profissionais/clientes).
  try {
    await driver.wait(
      until.elementLocated(
        By.xpath(
          `//table[@aria-label='Compromissos agendados']//tr[contains(normalize-space(.), '${text}')]`,
        ),
      ),
      timeoutMs,
    );
  } catch (error) {
    const snippet = (await bodyText()).replace(/\s+/g, " ").slice(0, 900);
    throw new Error(
      `Esperando compromisso "${text}" na grade (timeout). Página (início): ${snippet}`,
    );
  }
}

async function setDateTimeLocalById(id, value) {
  const input = await driver.findElement(By.id(id));
  await driver.executeScript(
    `
      const el = arguments[0];
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(el, arguments[1]);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    `,
    input,
    value,
  );
  // Confirma que o React enxergou o valor (o tracker do React ignora
  // atribuições diretas; o setter nativo + eventos faz o onChange rodar).
  const actual = await input.getAttribute("value");
  assert.equal(actual, value, `datetime-local #${id} deve refletir ${value}`);
  return input;
}

function datePlusDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (part) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

async function ensureAgendaUnlocked() {
  // Perfil limpo do E2E: sem senha definida, o gate libera direto.
  // Se já houver senha (perfil reutilizado), exercita o desbloqueio apenas
  // quando a tela de bloqueio aparecer; sem credencial conhecida, o
  // cenário principal é executado no perfil sem senha.
  await driver.wait(
    async () => {
      const text = await bodyText();
      return text.includes("Agendamentos") || text.includes("Agenda protegida");
    },
    15_000,
  );

  const text = await bodyText();
  if (text.includes("Agenda protegida")) {
    const password = process.env.NEW_SIAC_E2E_AGENDA_PASSWORD;
    assert.ok(
      password,
      "Agenda protegida por senha: defina NEW_SIAC_E2E_AGENDA_PASSWORD ou rode via tests/e2e/run.ps1 (perfil isolado NEW_SIAC_DATA_DIR).",
    );
    await fillById("agenda-lock-password", password);
    await clickButtonByText("Desbloquear Agenda");
    await waitForHeading("Agendamentos");
  }
}

describe("Agenda (TASK-015)", () => {
  before(async () => {
    tauriDriverProcess = spawn("tauri-driver", [], { stdio: "inherit" });
    tauriDriverProcess.on("error", (error) => {
      tauriDriverError = error;
    });
    await waitForTauriDriver();

    const capabilities = new Capabilities();
    capabilities.setBrowserName("wry");
    capabilities.set("tauri:options", { application: applicationPath });

    driver = await new Builder()
      .usingServer("http://127.0.0.1:4444/")
      .withCapabilities(capabilities)
      .build();
  });

  after(async () => {
    try {
      if (driver) {
        await driver.quit();
      }
    } finally {
      tauriDriverProcess?.kill();
    }
  });

  it("fluxo principal: profissional, cliente, compromissos e exclusão", async () => {
    const stamp = Date.now().toString().slice(-6);
    const professionalName = `E2E Prof ${stamp}`;
    const clientName = `E2E Cliente ${stamp}`;
    const personalTitle = `E2E Pessoal ${stamp}`;

    // Abertura do módulo Agenda a partir da sidebar.
    const heading = await driver.wait(until.elementLocated(By.css("h1")), 15_000);
    assert.equal(await heading.getText(), "Limpeza e governança SIAC");

    await clickButtonByText("Agenda");
    await ensureAgendaUnlocked();
    assert.equal(
      (await driver.findElement(By.css("h1")).getText()),
      "Agendamentos",
    );

    // Profissional. A sidebar fecha/abre o grupo ao clicar em "Agenda";
    // clicar no pai quando o filho já está visível pode fechar o grupo.
    // Por isso os filhos são abertos por aria-current quando já ativos.
    async function openAgendaChild(label) {
      await driver.executeScript(
        `
          const current = document.querySelector("button[aria-current='page']");
          if (current && current.textContent.trim() === arguments[0]) return true;
          const btn = [...document.querySelectorAll('button')].find(
            (b) => b.textContent.trim() === arguments[0],
          );
          if (!btn) return false;
          btn.click();
          return true;
        `,
        label,
      );
    }

    await openAgendaChild("Profissionais");
    await waitForHeading("Profissionais");
    await fillById("agenda-professional-name", professionalName);
    await fillById("agenda-professional-specialty", "E2E");
    await clickButtonByText("Gravar");
    // O service grava nome/especialidade em maiúsculas (como na origem).
    await waitForBodyText(professionalName.toUpperCase());

    // Cliente (apelido curto, autoexplicativo; D5/D6 não se aplicam aqui).
    await openAgendaChild("Clientes");
    await waitForHeading("Clientes");
    await clickButtonByText("Novo Cliente");
    await fillById("agenda-client-name", clientName);
    await clickButtonByText("Gravar");
    await waitForBodyText(clientName);

    // Amplia o filtro para conter os compromissos criados abaixo. O
    // formulário de filtro só reconsulta no submit (loadAppointments
    // depende dos estados); sem empresa, a lista usa os defaults de hoje.
    await openAgendaChild("Agenda");
    await ensureAgendaUnlocked();
    await waitForHeading("Agendamentos");
    await setDateInputById("agenda-filter-from", datePlusDays(-30));
    await setDateInputById("agenda-filter-to", datePlusDays(30));
    await driver.executeScript(
      "document.getElementById('agenda-filter-from').form.requestSubmit();",
    );
    await driver.wait(
      async () => !(await bodyText()).includes("Carregando compromissos"),
      15_000,
    );

    const apptDay = datePlusDays(1);

    // Compromisso profissional.
    await clickButtonByText("Novo compromisso");
    await driver.wait(
      until.elementLocated(By.xpath("//h2[normalize-space(.)='Novo compromisso']")),
      10_000,
    );
    await setSelectById("agenda-appointment-kind", "professional");
    await setDateTimeLocalById("agenda-appointment-starts", `${apptDay}T09:00`);
    await setDateTimeLocalById("agenda-appointment-ends", `${apptDay}T10:00`);

    const professionalUpper = professionalName.toUpperCase();
    const professionalOption = await driver.findElement(
      By.xpath(
        `//select[@id='agenda-appointment-professional']/option[contains(normalize-space(.), '${professionalUpper}')]`,
      ),
    );
    const professionalOptionValue = await professionalOption.getAttribute("value");
    assert.ok(professionalOptionValue);
    await setSelectById(
      "agenda-appointment-professional",
      professionalOptionValue,
    );

    const clientOption = await driver.findElement(
      By.xpath(
        `//select[@id='agenda-appointment-client']/option[contains(normalize-space(.), '${clientName}')]`,
      ),
    );
    const clientOptionValue = await clientOption.getAttribute("value");
    assert.ok(clientOptionValue);
    await setSelectById("agenda-appointment-client", clientOptionValue);

    await clickButtonByText("Criar compromisso");
    await waitForAppointmentRow(clientName);

    // Compromisso pessoal (título livre), sem choque com o profissional.
    await clickButtonByText("Novo compromisso");
    await driver.wait(
      until.elementLocated(By.xpath("//h2[normalize-space(.)='Novo compromisso']")),
      10_000,
    );
    await setSelectById("agenda-appointment-kind", "personal");
    // O título só entra no DOM no kind pessoal; espera o campo antes de digitar.
    await driver.wait(
      until.elementLocated(By.id("agenda-appointment-title")),
      10_000,
    );
    await fillById("agenda-appointment-title", personalTitle);
    await setDateTimeLocalById("agenda-appointment-starts", `${apptDay}T11:00`);
    await setDateTimeLocalById("agenda-appointment-ends", `${apptDay}T12:00`);
    assert.equal(
      await driver.findElement(By.id("agenda-appointment-kind")).getAttribute("value"),
      "personal",
    );
    const titleValue = await driver
      .findElement(By.id("agenda-appointment-title"))
      .getAttribute("value");
    assert.equal(titleValue, personalTitle, "título deve estar preenchido");
    const startsValue = await driver
      .findElement(By.id("agenda-appointment-starts"))
      .getAttribute("value");
    const endsValue = await driver
      .findElement(By.id("agenda-appointment-ends"))
      .getAttribute("value");
    const dialogText = await driver.findElement(By.css("body")).getText();
    assert.ok(
      dialogText.includes("Criar compromisso") ||
        dialogText.includes("Criar mesmo assim"),
      `botão de criação visível no diálogo: ${dialogText.slice(0, 400)}`,
    );
    void startsValue;
    void endsValue;
    await clickButtonByText("Criar compromisso");
    await waitForAppointmentRow(personalTitle);

    // Consulta unificada: os dois aparecem juntos na mesma grade.
    const gridText = await driver
      .findElement(By.xpath("//table[@aria-label='Compromissos agendados']"))
      .getText();
    assert.ok(gridText.includes(clientName), "grade unificada com o profissional");
    assert.ok(gridText.includes(personalTitle), "grade unificada com o pessoal");

    // Exclusão do compromisso pessoal, com confirmação.
    const personalRow = await driver.findElement(
      By.xpath(
        `//tr[.//*[contains(normalize-space(.), '${personalTitle}')]]`,
      ),
    );
    const deleteButton = await personalRow.findElement(
      By.xpath(".//button[@aria-label='Excluir compromisso']"),
    );
    await deleteButton.click();
    const confirmButton = await driver.wait(
      until.elementLocated(
        By.xpath("//button[normalize-space(.)='Excluir']"),
      ),
      10_000,
    );
    await confirmButton.click();
    await driver.wait(
      async () => !(await bodyText()).includes(personalTitle),
      15_000,
    );

    const afterDelete = await bodyText();
    assert.ok(!afterDelete.includes(personalTitle), "pessoal excluído");
    assert.ok(afterDelete.includes(clientName), "profissional permanece");
  });
});
