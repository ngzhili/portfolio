'use client';

/**
 * AgentRuntime — the "How the sandboxed agent runtime works" deep dive, right
 * after Agent systems (card 02 links here). A scroll-driven story: the track is tall, the frame inside it is
 * sticky, and the scroll position through the track picks one of the stages
 * in `agentRuntime.stages` (content/site.ts). RuntimeDiagram does the drawing.
 *
 * The visible caption is decorative for assistive tech (aria-hidden); the full
 * story is in a screen-reader-only list, so nothing depends on scrolling.
 */
import { useRef, useState } from 'react';
import { AnimatePresence, motion, useMotionValueEvent, useScroll } from 'framer-motion';
import { Section } from '@/components/layout/Section';
import { RuntimeDiagram } from '@/components/ui/RuntimeDiagram';
import { useStableReducedMotion } from '@/components/motion/useStableReducedMotion';
import { agentRuntime } from '@content/site';

const { stages } = agentRuntime;
const N = stages.length;
// Scroll distance per stage, in small-viewport heights.
const PER_STAGE_SVH = 45;

export function AgentRuntime() {
  const trackRef = useRef<HTMLDivElement>(null);
  const reduced = useStableReducedMotion();
  const [stage, setStage] = useState(0);

  const { scrollYProgress } = useScroll({ target: trackRef, offset: ['start start', 'end end'] });
  useMotionValueEvent(scrollYProgress, 'change', (p) => {
    setStage(Math.min(N - 1, Math.max(0, Math.floor(p * N))));
  });

  const goTo = (i: number) => {
    const el = trackRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const span = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + (span * (i + 0.5)) / N, behavior: reduced ? 'auto' : 'smooth' });
  };

  const current = stages[stage];

  return (
    <Section
      id="agent-runtime"
      eyebrow={agentRuntime.eyebrow}
      title={agentRuntime.title}
      intro={agentRuntime.intro}
    >
      <ol className="sr-only">
        {stages.map((s) => (
          <li key={s.title}>
            {s.title}. {s.body}
          </li>
        ))}
      </ol>

      <a
        href="#experience"
        className="-mt-6 mb-4 inline-block font-mono text-xs text-faint underline decoration-dotted underline-offset-4 transition-colors duration-[var(--m-dur)] hover:text-cyan sm:-mt-8"
      >
        Skip the deep dive ↓
      </a>

      <div ref={trackRef} className="relative" style={{ height: `calc(${N * PER_STAGE_SVH}svh + 100svh)` }}>
        <div className="sticky top-16 flex h-[calc(100svh-4rem)] flex-col gap-4 pb-5 pt-3">
          <div className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-border bg-surface/40">
            <RuntimeDiagram
              stage={stage}
              reduced={reduced}
              labels={agentRuntime.labels}
              metrics={agentRuntime.metrics}
              description={`Agent runtime diagram, stage ${stage + 1} of ${N}: ${current.title}.`}
            />
          </div>

          <div className="grid min-h-[12.5rem] grid-cols-1 gap-x-8 gap-y-3 sm:min-h-[9.5rem] md:min-h-[7.5rem] md:grid-cols-[1fr_auto]">
            <div aria-hidden className="relative">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={stage}
                  initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.22 }}
                >
                  <p className="font-mono text-xs text-cyan">
                    {String(stage + 1).padStart(2, '0')} / {String(N).padStart(2, '0')}
                  </p>
                  <h3 className="mt-1 text-lg font-semibold text-text sm:text-xl">{current.title}</h3>
                  <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-muted sm:text-[0.95rem]">
                    {current.body}
                  </p>
                </motion.div>
              </AnimatePresence>
            </div>

            <nav aria-label="Runtime stages" className="flex items-start gap-2 md:pt-1">
              {stages.map((s, i) => (
                <button
                  key={s.title}
                  type="button"
                  onClick={() => goTo(i)}
                  aria-label={`Stage ${i + 1}: ${s.title}`}
                  aria-current={i === stage ? 'step' : undefined}
                  className="group grid h-8 w-8 place-items-center rounded-full"
                >
                  <span
                    className={`block h-2 rounded-full transition-all duration-[var(--m-dur)] ${
                      i === stage ? 'w-6 bg-cyan' : 'w-2 bg-faint/50 group-hover:bg-muted'
                    }`}
                  />
                </button>
              ))}
            </nav>
          </div>
        </div>
      </div>
    </Section>
  );
}
