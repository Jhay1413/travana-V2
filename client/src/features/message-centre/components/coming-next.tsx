import { CARD, CARD_PAD_EDITOR, H2, SUBTITLE } from "./classes";

/** Placeholder shown by a tab until its package is built. */
export function ComingNext({ title }: { title: string }) {
  return (
    <section className={`${CARD} ${CARD_PAD_EDITOR}`} data-testid="tab-coming-next">
      <h2 className={H2}>{title}</h2>
      <p className={SUBTITLE}>This part is coming next.</p>
    </section>
  );
}
