"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUpRight, CalendarDays, Check, CheckCheck, Inbox } from "lucide-react";
import { storyFrame, storyTime } from "@/lib/scroll-story.mjs";

const chapters = [
  { title: "Catch the request.", detail: "Olivia asks for a quote on your website. Her details and her permission to be contacted are saved together.", short: "Request" },
  { title: "Reply with context.", detail: "Your team opens one inbox and sees what she needs and how long she has waited.", short: "Reply" },
  { title: "Plan the next step.", detail: "Set a follow-up date. If it passes, the inbox marks the lead as overdue.", short: "Follow-up" },
];

export default function LeadFlowStory({ motion, onContact }: { motion: boolean; onContact: () => void }) {
  const root = useRef<HTMLElement>(null);
  const sticky = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const failed = useRef(false);
  const [source, setSource] = useState<string>();
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState(2);

  useEffect(() => {
    const section = root.current;
    const panel = sticky.current;
    const visual = stage.current;
    const film = video.current;
    if (!section || !panel || !visual || !film) return;

    let frame = 0;
    let inView = false;
    let pinned = false;
    let targetProgress = 1;
    const seek = () => {
      if (!motion || !inView || document.hidden || failed.current || film.seeking || film.readyState < 2) return;
      const target = storyTime(film.duration, targetProgress);
      if (Math.abs(film.currentTime - target) > .06) {
        try { film.currentTime = target; } catch { /* A poster remains usable before metadata arrives. */ }
      }
    };
    const update = () => {
      frame = 0;
      if (!motion || document.hidden || !inView) return;
      const rect = (pinned ? section : visual).getBoundingClientRect();
      const state = storyFrame({ top: rect.top, height: rect.height, viewport: innerHeight, pinned });
      targetProgress = state.progress;
      section.style.setProperty("--story-progress", String(state.progress));
      section.style.setProperty("--reply-reveal", String(state.reply));
      section.style.setProperty("--booking-reveal", String(state.booking));
      setStep(previous => previous === state.step ? previous : state.step);
      seek();
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const resize = () => {
      // Tall content, small screens and zoomed layouts retain ordinary scrolling.
      pinned = motion && innerWidth >= 960 && innerHeight >= 760 && panel.offsetHeight <= innerHeight + 1;
      section.dataset.pinned = String(pinned);
      schedule();
    };
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      if (inView && motion && !failed.current) {
        setSource(previous => previous ?? (matchMedia("(max-width: 760px)").matches
          ? "/videos/orbitflow-journey-mobile.mp4"
          : "/videos/orbitflow-journey-desktop.mp4"));
      }
      schedule();
    }, { rootMargin: "120px 0px" });
    observer.observe(section);
    const measure = new ResizeObserver(resize);
    measure.observe(panel);
    film.addEventListener("loadeddata", schedule);
    film.addEventListener("seeked", schedule);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", schedule);
    resize();
    return () => {
      observer.disconnect();
      measure.disconnect();
      film.removeEventListener("loadeddata", schedule);
      film.removeEventListener("seeked", schedule);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", schedule);
      cancelAnimationFrame(frame);
      delete section.dataset.pinned;
      section.style.removeProperty("--story-progress");
      section.style.removeProperty("--reply-reveal");
      section.style.removeProperty("--booking-reveal");
    };
  }, [motion]);

  return <section ref={root} id="proof" className="proof-reel" data-film="story" data-step={motion ? step : 2} aria-labelledby="proof-title">
    <div ref={sticky} className="proof-reel-sticky">
      <div className="proof-film" aria-hidden="true">
        <img src="/images/orbitflow-journey-poster.jpg" alt="" width={1440} height={810} loading="lazy"/>
        <video ref={video} src={source} data-ready={motion && ready} muted playsInline preload={source ? "auto" : "none"} tabIndex={-1}
          poster="/images/orbitflow-journey-poster.jpg" onLoadedData={() => setReady(true)} onError={() => { failed.current = true; setReady(false); }}/>
      </div>
      <div className="proof-shade" aria-hidden="true"/>
      <div className="proof-content shell">
        <div className="proof-topline"><span className="eyebrow">FOLLOW ONE LEAD</span><span className="proof-disclaimer">Simulated example · no messages sent</span></div>
        <div className="proof-layout">
          <div className="proof-copy">
            <h2 id="proof-title">One message.<br/><span>A clear next step.</span></h2>
            <p>See what happens after someone asks for a new kitchen on your website.</p>
            <ol className="proof-chapters">{chapters.map((chapter, index) => <li key={chapter.short} data-current={step === index}>
              <span className="proof-chapter-number">0{index + 1}</span><div><h3>{chapter.title}</h3><p>{chapter.detail}</p></div>
            </li>)}</ol>
            <button className="button button-primary" onClick={onContact}>Get a demo <ArrowUpRight size={18}/></button>
          </div>
          <div ref={stage} className="proof-stage" aria-hidden="true">
            <div className="proof-caption">A new lead comes in.<strong>Your team knows what to do.</strong></div>
            <div className="proof-device">
              <div className="proof-device-top"><span>ORBITFLOW / SAMPLE LEAD</span><span>EXAMPLE</span></div>
              <div className="proof-lead"><span className="proof-avatar">O</span><div><small>NEW WEBSITE LEAD</small><strong>Olivia · sample customer</strong><p>Asked about: kitchen renovation</p></div></div>
              <div className="proof-permission"><CheckCheck size={14}/>Permission to contact recorded</div>
              <div className="proof-line"/><div className="proof-action proof-action-one"><span><Inbox size={17}/></span><div><small>YOUR INBOX</small><strong>First reply recorded</strong></div><Check size={17}/></div>
              <div className="proof-line"/><div className="proof-action proof-action-two"><span><CalendarDays size={17}/></span><div><small>NEXT FOLLOW-UP</small><strong>Tuesday at 10:00</strong></div><CheckCheck size={17}/></div>
              <div className="proof-status"><span><Check size={16}/></span><div><strong>Nothing left to remember</strong><small>The date and details are saved.</small></div></div>
            </div>
          </div>
        </div>
        <div className="proof-bottom"><ol className="proof-rail" aria-label="Example stages">{chapters.map((chapter, index) => <li key={chapter.short} data-current={(motion ? step : 2) === index}><span>0{index + 1}</span>{chapter.short}</li>)}</ol><a href="#in-action">See more examples <ArrowDown size={15}/></a></div>
      </div>
    </div>
  </section>;
}
