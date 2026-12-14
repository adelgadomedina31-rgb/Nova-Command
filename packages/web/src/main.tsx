import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LazyMotion, MotionConfig, domAnimation } from "framer-motion";
import { App } from "./App";
import { TipProvider } from "./common";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation} strict>
        <TipProvider delayDuration={150}>
          <App />
        </TipProvider>
      </LazyMotion>
    </MotionConfig>
  </StrictMode>,
);
