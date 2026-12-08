"use client";

import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { Icon } from "../Icon";

/**
 * The outreach toolbar. The checkboxes stay native, so the form still submits the right set with
 * JavaScript off; this island only keeps the count, the row marks, and the two bulk toggles honest.
 *
 * `total` is the server's count of checked boxes (they start checked). The first paint can therefore
 * say "23 markerade" before the effect has looked at the DOM.
 */
export function CrmSendBar({ total }: { total: number }) {
  const [selected, setSelected] = useState(total);
  const { pending } = useFormStatus();

  useEffect(() => {
    const form = document.getElementById("crm-send");
    if (!(form instanceof HTMLFormElement)) return;
    const sync = () => setSelected(paint(form));
    sync();
    form.addEventListener("change", sync);
    return () => form.removeEventListener("change", sync);
  }, []);

  function setAll(checked: boolean) {
    const form = document.getElementById("crm-send");
    if (!(form instanceof HTMLFormElement)) return;
    for (const box of accountBoxes(form)) box.checked = checked;
    setSelected(paint(form));
  }

  const marked = selected === 0 ? "Inget markerat" : selected === 1 ? "1 markerad" : `${selected} markerade`;
  const sendLabel =
    selected === 0
      ? "Skicka första utskicket"
      : selected === 1
        ? "Skicka första utskicket till 1 förening"
        : `Skicka första utskicket till ${selected} föreningar`;

  return (
    <div className="crm-sendbar">
      <span className="marked" aria-live="polite">
        {marked}
      </span>
      <button type="button" className="btn secondary small" onClick={() => setAll(true)}>
        Markera alla
      </button>
      <button type="button" className="btn secondary small" onClick={() => setAll(false)}>
        Avmarkera alla
      </button>
      <button type="submit" className="btn" disabled={pending || selected === 0} aria-busy={pending}>
        <Icon name="send" size={17} />
        {pending ? "Skickar…" : sendLabel}
      </button>
    </div>
  );
}

function accountBoxes(form: HTMLFormElement) {
  return [...form.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="account"]')];
}

/** Writes the selected mark onto each row and returns how many boxes are checked. */
function paint(form: HTMLFormElement) {
  const all = accountBoxes(form);
  for (const box of all) {
    box.closest(".crm-row")?.classList.toggle("is-selected", box.checked);
  }
  return all.filter((box) => box.checked).length;
}
