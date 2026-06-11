import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App";
import { initNativeShell } from "./platform/native";
import "./styles.css";

initNativeShell();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
