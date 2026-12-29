/** Button text whose letters swell one after another on hover, without the word changing width. */
export function ButtonLabel({ text }: { text: string }) {
  return (
    <span aria-hidden="true" className="button-label">
      {[...text].map((c, i) => (
        <span key={i} data-letter={c} style={{ animationDelay: `${i * 28}ms` }}>
          {c}
        </span>
      ))}
      <i />
    </span>
  );
}
