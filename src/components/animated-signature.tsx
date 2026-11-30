import "@/components/animated-signature.css";
import { useEffect, useRef } from "react";

import { SignaturePaths } from "./signature-paths";

const SIGNATURE_ANIMATE_CLASS = "signature-animate";

const AnimatedSignature = () => {
  const rootRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const element = rootRef.current;
    if (!element) {
      return;
    }

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    const startAnimation = (): void => {
      element.classList.add(SIGNATURE_ANIMATE_CLASS);
    };

    if (typeof IntersectionObserver === "undefined") {
      startAnimation();
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) {
          return;
        }
        startAnimation();
        observer.disconnect();
      },
      { threshold: 0.25 }
    );

    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <svg
      ref={rootRef}
      aria-label="Signature"
      height="152"
      viewBox="87.312 61.102 387.438 197.909"
      width="130"
      xmlns="http://www.w3.org/2000/svg"
    >
      <polygon
        fill="#ffffff00"
        points="0,0 0,340 558,340 558,0"
        stroke="none"
      />
      <SignaturePaths />
    </svg>
  );
};

export default AnimatedSignature;
