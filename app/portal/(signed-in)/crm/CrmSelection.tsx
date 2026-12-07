"use client";

/** Toggles every BRF checkbox in the outreach form. Does not submit. */
export function CrmSelection() {
  function setAll(checked: boolean) {
    const form = document.getElementById("crm-send");
    if (!(form instanceof HTMLFormElement)) return;
    form.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="account"]').forEach((input) => {
      input.checked = checked;
    });
  }

  return (
    <>
      <button type="button" className="btn secondary small" onClick={() => setAll(true)}>
        Markera alla
      </button>
      <button type="button" className="btn secondary small" onClick={() => setAll(false)}>
        Avmarkera alla
      </button>
    </>
  );
}
