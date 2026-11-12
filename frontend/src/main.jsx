import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Inter, served with the app (no request to an external font service), so it also works offline.
import "@fontsource-variable/inter";
import "./index.css";
import App from "./App.jsx";

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
