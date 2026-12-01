import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronDown, ChevronUp, ArrowRight,
  Sparkles, ImageIcon, Layers
} from 'lucide-react';
import { Button } from '../components/primitives/Button';
import { CompareSlider } from '../components/results/CompareSlider';


const STEPS = [
  {
    step: '1',
    label: 'Take a photo',
    desc: 'Stand in a corner with the lights on. Hold your phone at chest height and get the whole room in.',
  },
  {
    step: '2',
    label: 'Pick a style',
    desc: 'Look through the examples. Add a note if you want, like "keep my blue sofa".',
  },
  {
    step: '3',
    label: 'Compare and tweak',
    desc: 'Drag the slider to see before and after. Ask for changes in plain words, like "make the rug round".',
  }
];

const FAQ = [
  { q: 'What photos work best?', a: 'JPG, PNG or WebP, up to 10 MB. Stand in a corner, keep the camera level, turn the lights on, and get the whole room in. Landscape photos work better than portrait.' },
  { q: 'How long does it take?', a: 'Usually 30 to 90 seconds. It depends on the AI service you use.' },
  { q: 'Will it change my walls and windows?', a: 'It tries not to. Sometimes small things shift. Use the before/after slider to check. If something is wrong, use "Change something" and say what to fix.' },
  { q: 'Is it free?', a: 'RoomCanvas is free. The AI services bill you separately. Gemini has a free tier with daily limits. Replicate charges per image. Check their pricing pages.' },
  { q: 'Can I change just one thing?', a: 'Yes. Type it in "Change something", like "make the walls light green". Each change makes a new version. Your first design stays.' },
  { q: 'Are the sizes and prices right?', a: 'No. They are rough guesses from the photo. Treat them as a starting point.' },
];

const GOOD_TO_KNOW = [
  {
    title: "It's a picture, not a plan.",
    body: 'Sizes and prices are rough guesses. Check with a tape and a shop before you buy.',
  },
  {
    title: 'Walls and windows usually stay put.',
    body: 'Sometimes small things move. Use the slider to check, and tell it what to fix.',
  },
  {
    title: 'Your photos are private.',
    body: 'Only you can see them. You can delete any design, or all of them, in Settings.',
  },
];

export function LandingPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  return (
    <div className="flex flex-col">
      
      {/* ── HERO SECTION ─────────────────────────────────────────── */}
      <section className="relative overflow-hidden min-h-[75vh] lg:min-h-[85vh] flex items-center justify-center pt-8 sm:pt-12 lg:pt-20 pb-12 lg:pb-16">
        <div className="mx-auto max-w-[1280px] px-4 sm:px-6 flex flex-col lg:flex-row items-center gap-8 sm:gap-10 lg:gap-20 w-full relative z-10">
          
          {/* Left Column: Content */}
          <div className="flex-1 flex flex-col items-start text-left max-w-2xl lg:pt-10">
            <motion.h1 
              initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}
              className="text-[clamp(2rem,8vw,4.25rem)] sm:text-[clamp(2.4rem,5vw,4.25rem)] font-bold tracking-tight leading-[1.08] text-text-primary text-balance"
            >
              See your room in a{' '}
              <span className="text-accent">new style.</span>
            </motion.h1>

            <motion.p 
              initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, delay: 0.06 }}
              className="text-base sm:text-lg text-text-secondary max-w-[90%] sm:max-w-xl leading-relaxed text-pretty mt-4 sm:mt-6"
            >
              Upload a photo, pick a style, and get a new version of the same room. Your walls, windows and doors stay where they are.
            </motion.p>

            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, delay: 0.12 }}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:gap-4 mt-6 sm:mt-8 w-full sm:w-auto"
            >
              <Button size="lg" asChild className="h-11 sm:h-12 px-6 text-sm sm:text-[15px] shadow-lg shadow-accent/20 hover:shadow-xl hover:shadow-accent/30 transition-all w-[90%] sm:w-auto justify-center mx-auto sm:mx-0">
                <Link to="/upload">Try it with your room <ArrowRight className="h-4 w-4 ml-1.5" /></Link>
              </Button>
              <Button variant="ghost" size="lg" className="h-11 sm:h-12 px-6 text-sm sm:text-[15px] w-[90%] sm:w-auto justify-center mx-auto sm:mx-0" onClick={() => document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' })}>
                See how it works
              </Button>
            </motion.div>

            <p className="text-xs sm:text-sm text-text-secondary mt-5 text-center sm:text-left w-full">
              Takes about a minute. Works on your phone. You&apos;ll need your own free Gemini key — we show you how.
            </p>
          </div>

          {/* Right Column: Interactive Slider */}
          <motion.div 
             initial={{ opacity: 0, x: 40 }}
             animate={{ opacity: 1, x: 0 }}
             transition={{ duration: 0.7, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
             className="flex-1 w-full max-w-3xl lg:max-w-none px-2 sm:px-0"
          >
             <CompareSlider
                beforeSrc="/originalroom.png"
                afterSrc="/redesignedroom.png"
                animateOnCached
                className="rounded-xl sm:rounded-2xl shadow-2xl border border-border"
             />
          </motion.div>

        </div>
      </section>

      {/* ── HOW IT WORKS ───────────────────────────────────────── */}
      <section id="how-it-works" className="py-12 sm:py-16 lg:py-24 bg-surface-alt/40 border-y border-border">
        <div className="mx-auto max-w-content px-4 sm:px-6">
          <div className="text-center mb-8 sm:mb-12 lg:mb-16">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-primary mb-2 sm:mb-4">How it works</h2>
            <p className="text-sm sm:text-base text-text-secondary">From snapshot to stunning design in three simple steps.</p>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8 lg:gap-10 relative">
             {STEPS.map((step, i) => (
               <div key={i} className="flex flex-col items-start text-left bg-surface border border-border p-5 sm:p-6 rounded-2xl">
                  <div className="w-8 h-8 rounded-lg bg-accent-subtle text-accent flex items-center justify-center font-bold text-sm mb-4">
                    {step.step}
                  </div>
                  <h3 className="text-base sm:text-[17px] font-semibold text-text-primary mb-2">{step.label}</h3>
                  <p className="text-sm text-text-secondary leading-relaxed">{step.desc}</p>
               </div>
             ))}
          </div>
        </div>
      </section>

      {/* ── WHAT YOU CAN DO ─────────────────────────────────────── */}
      <section className="py-12 sm:py-16 lg:py-24">
        <div className="mx-auto max-w-[1024px] px-4 sm:px-6">
          <div className="text-center mb-8 sm:mb-12">
             <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-primary">Built around your real room</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
            <div className="rounded-2xl bg-surface border border-border p-6 flex flex-col">
               <ImageIcon className="h-5 w-5 text-accent mb-3" />
               <h3 className="text-lg font-semibold text-text-primary mb-2">Pick a style from examples</h3>
               <p className="text-text-secondary text-sm leading-relaxed">
                 Choose from 10 styles like Scandinavian, Japandi, or Modern Minimalist, and add your own colour or furniture notes.
               </p>
            </div>
            <div className="rounded-2xl bg-surface border border-border p-6 flex flex-col">
               <Sparkles className="h-5 w-5 text-accent mb-3" />
               <h3 className="text-lg font-semibold text-text-primary mb-2">Keep or avoid items</h3>
               <p className="text-text-secondary text-sm leading-relaxed">
                 Tell it what to keep, what to leave out, and what lighting mood you want before generating.
               </p>
            </div>
            <div className="rounded-2xl bg-surface border border-border p-6 flex flex-col">
               <Layers className="h-5 w-5 text-accent mb-3" />
               <h3 className="text-lg font-semibold text-text-primary mb-2">Change one thing at a time</h3>
               <p className="text-text-secondary text-sm leading-relaxed">
                 Ask for changes in plain words like &ldquo;make the walls light green&rdquo;. Every edit keeps its own version.
               </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── GOOD TO KNOW ───────────────────────────────────────── */}
      <section className="py-10 sm:py-14 border-y border-border bg-surface-alt/50">
         <div className="mx-auto max-w-[1024px] px-4 sm:px-6">
            <h2 className="text-lg font-semibold text-text-primary mb-6 text-center">Good to know</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
               {GOOD_TO_KNOW.map((item) => (
                 <div key={item.title} className="p-5 bg-surface border border-border rounded-xl">
                    <h3 className="text-sm font-semibold text-text-primary mb-1.5">{item.title}</h3>
                    <p className="text-sm text-text-secondary leading-relaxed">{item.body}</p>
                 </div>
               ))}
            </div>
         </div>
      </section>

      {/* ── FAQ ──────────────────────────────────────────────────── */}
      <section className="py-12 sm:py-16 lg:py-24" aria-labelledby="faq-heading">
        <div className="mx-auto max-w-[800px] px-4 sm:px-6">
          <div className="text-center mb-8 sm:mb-10 lg:mb-12">
            <h2 id="faq-heading" className="text-2xl sm:text-3xl font-bold tracking-tight text-text-primary">
              Frequently asked questions
            </h2>
          </div>

          <div className="divide-y divide-border border border-border bg-surface rounded-2xl sm:rounded-[24px] overflow-hidden shadow-sm">
            {FAQ.map((item, i) => (
              <div key={i}>
                <button
                  className="w-full flex items-center justify-between px-4 sm:px-6 py-4 sm:py-5 text-left hover:bg-surface-alt transition-colors duration-[180ms] focus-visible:outline-none focus-visible:bg-surface-alt cursor-pointer touch-manipulation active:scale-[0.99]"
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  aria-expanded={openFaq === i}
                >
                  <span className="text-sm sm:text-[15px] font-medium text-text-primary pr-3 sm:pr-4">{item.q}</span>
                  {openFaq === i ? <ChevronUp className="h-4 w-4 text-text-tertiary shrink-0" /> : <ChevronDown className="h-4 w-4 text-text-tertiary shrink-0" />}
                </button>
                <AnimatePresence>
                  {openFaq === i && (
                    <motion.div
                      initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }}
                      transition={{ duration: 0.22, ease: [0, 0, 0.2, 1] }}
                      className="overflow-hidden"
                    >
                      <p className="px-4 sm:px-6 pb-4 sm:pb-5 text-sm sm:text-[15px] text-text-secondary leading-relaxed bg-surface">
                        {item.a}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA BANNER ─────────────────────────────────────────── */}
      <section className="py-12 sm:py-16 lg:py-24 bg-gradient-to-b from-bg to-accent/5">
        <div className="mx-auto max-w-content px-4 sm:px-6 text-center flex flex-col items-center">
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-text-primary mb-3 sm:mb-4">
            Ready when you are.
          </h2>
          <p className="text-text-secondary mb-6 sm:mb-8 text-sm sm:text-base lg:text-[17px] max-w-md mx-auto leading-relaxed">
            Upload a photo and see your room in a new style.
          </p>
          <Link to="/upload">
            <Button size="lg" className="h-11 sm:h-12 lg:h-14 px-6 sm:px-8 text-sm sm:text-base shadow-xl shadow-accent/20 touch-manipulation active:scale-95">
              Start with a photo
            </Button>
          </Link>
        </div>
      </section>
    </div>
  );
}
