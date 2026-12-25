import { motion } from "motion/react";

/** Where the corridor lets you out. The words and links here are placeholders. */
export function EndPage({ onBack }: { onBack: () => void }) {
  return (
    <motion.section
      className="absolute inset-0 overflow-y-auto bg-background"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.6 }}
    >
      <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center gap-10 px-6 py-16">
        <h1 className="text-4xl leading-tight font-semibold tracking-tight text-balance sm:text-6xl">
          Have something to film?
        </h1>
        <dl className="border-t border-foreground/25">
          {["Email", "Instagram", "Phone"].map((label) => (
            <div key={label} className="flex justify-between gap-4 border-b border-foreground/25 py-4">
              <dt>{label}</dt>
              <dd className="opacity-50">To be added</dd>
            </div>
          ))}
        </dl>
        <button type="button" onClick={onBack} className="door-button self-start">
          Back to the corridor
        </button>
      </div>
    </motion.section>
  );
}
