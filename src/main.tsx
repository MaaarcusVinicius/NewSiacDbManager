import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app/App";
import { AppProviders } from "@/app/providers";
import { initializeFontPreference } from "@/features/appearance/font-preferences";
import { initializeThemePreference } from "@/features/appearance/theme-preferences";
import "@/styles/index.css";

initializeThemePreference();
initializeFontPreference();

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("The application root element was not found.");
}

createRoot(rootElement).render(
  <StrictMode>
    <AppProviders>
      <App />
    </AppProviders>
  </StrictMode>,
);
