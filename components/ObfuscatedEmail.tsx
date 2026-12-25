import "server-only";

function encodeHtmlEntities(value: string): string {
  return Array.from(value, (character) => `&#${character.codePointAt(0)};`).join("");
}

export function ObfuscatedEmail({ email, text }: { email: string; text?: string }) {
  if (!email) return null;

  // Encode every character before inserting HTML, including quotes and brackets.
  // A raw HTML wrapper is necessary: JSX would escape the entity ampersands.
  const href = encodeHtmlEntities(`mailto:${email}`);
  const label = encodeHtmlEntities(text || email);

  return (
    <span
      className="underline underline-offset-4"
      dangerouslySetInnerHTML={{ __html: `<a href="${href}">${label}</a>` }}
    />
  );
}
