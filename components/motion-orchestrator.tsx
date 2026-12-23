"use client";

import { useEffect } from "react";

// Cards in one row arrive as a wave. The gaps shrink so it does not read as a metronome.
const delays = [0, 80, 140, 180];

export default function MotionOrchestrator({ motion }: { motion: boolean }) {
  useEffect(() => {
    if (!motion) return;
    const reveals = new Map<Element, Animation>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        reveals.get(entry.target)?.play();
      }
    }, { rootMargin: "0px 0px -8% 0px" });
    document.querySelectorAll<HTMLElement>("[data-reveal]").forEach(el => {
      // Anything already on screen, or scrolled past, stays exactly where it is.
      if (el.getBoundingClientRect().top < innerHeight) return;
      const row = [...(el.parentElement?.children ?? [])].filter(item => item instanceof HTMLElement && item.dataset.reveal !== undefined && item.offsetTop === el.offsetTop);
      const reveal = el.animate([{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, transform: "none" }], {
        duration: 600, delay: delays[Math.min(row.indexOf(el), delays.length - 1)], easing: "cubic-bezier(.23,1,.32,1)", fill: "backwards",
      });
      reveal.pause();
      reveals.set(el, reveal);
      observer.observe(el);
    });
    // Looping illustrations only run while they can be seen.
    const loops = new IntersectionObserver(entries => entries.forEach(entry => entry.target.toggleAttribute("data-live", entry.isIntersecting)));
    document.querySelectorAll(".service-card").forEach(el => loops.observe(el));
    return () => {
      observer.disconnect(); loops.disconnect();
      reveals.forEach(reveal => reveal.cancel());
    };
  }, [motion]);
  return null;
}
