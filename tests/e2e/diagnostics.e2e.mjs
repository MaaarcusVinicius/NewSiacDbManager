import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Builder, By, Capabilities, until } from "selenium-webdriver";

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

describe("NewSiacDbManager desktop shell", () => {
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

  it("navigates to diagnostics and receives the Rust response and event", async () => {
    const heading = await driver.wait(
      until.elementLocated(By.css("h1")),
      15_000,
    );
    assert.equal(await heading.getText(), "Limpeza e governança SIAC");

    await driver
      .findElement(By.xpath("//button[normalize-space(.)='Diagnóstico técnico']"))
      .click();

    const diagnosticsHeading = await driver.wait(
      until.elementLocated(
        By.xpath("//h1[normalize-space(.)='Diagnóstico do sistema']"),
      ),
      10_000,
    );
    assert.equal(await diagnosticsHeading.getText(), "Diagnóstico do sistema");

    const body = await driver.findElement(By.css("body"));
    await driver.wait(async () => (await body.getText()).includes("Conectado"), 10_000);
    await driver.wait(
      async () => (await body.getText()).includes("Backend sinalizou pronto"),
      10_000,
    );

    await driver
      .findElement(By.xpath("//button[normalize-space(.)='Conexão Oracle']"))
      .click();

    const oracleHeading = await driver.wait(
      until.elementLocated(By.xpath("//h1[normalize-space(.)='Conectar a um servidor Oracle']")),
      10_000,
    );
    assert.equal(await oracleHeading.getText(), "Conectar a um servidor Oracle");
    assert.ok(
      (await body.getText()).includes("Conectar Oracle"),
      "Oracle page exposes the connection action",
    );
    assert.ok(
      (await body.getText()).includes("Conexões salvas"),
      "Oracle page exposes saved connection management",
    );
    assert.ok(
      (await body.getText()).includes("Salvar conexão"),
      "Oracle page requires an explicit save action",
    );

    const dbaSubmenu = await driver.findElement(
      By.xpath("//button[normalize-space(.)='Usuários Oracle']"),
    );
    assert.ok(await dbaSubmenu.isDisplayed(), "Usuários Oracle submenu is visible");

    await dbaSubmenu.click();
    await driver.wait(
      async () => (await body.getText()).includes("Conexão Oracle necessária"),
      10_000,
    );
    assert.ok(
      (await body.getText()).includes("informe usuário, senha e IP do servidor"),
      "DBA submenu is guarded until Oracle is connected",
    );
  });
});
