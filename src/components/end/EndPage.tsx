import type { RefObject } from "react";
import type { DoorRect } from "@/components/intro/Doorway";

/** Where the corridor lets you out. The words and links here are placeholders. */
type Props = {
  buttonRef: RefObject<HTMLButtonElement | null>;
  buttonHidden: boolean;
  onBack: (from: DoorRect) => void;
};

export function EndPage({ buttonRef, buttonHidden, onBack }: Props) {
  return (
    <section className="absolute inset-0 overflow-y-auto bg-background">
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
        <button
          ref={buttonRef}
          type="button"
          onClick={(e) => {
            const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
            onBack({ left, top, width, height });
          }}
          className={buttonHidden ? "door-button invisible self-center" : "door-button self-center"}
        >
          Back to the corridor
        </button>
      </div>
    </section>
  );
}
