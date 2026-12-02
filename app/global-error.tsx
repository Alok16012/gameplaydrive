"use client";

import { useEffect } from "react";
import { reportClientError } from "./components/ui";

// The last line of defence: a crash in the root layout itself. It replaces the whole document, so it carries its own
// <html> / <body> and plain inline styles (the app's stylesheet may not be there).
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => { console.error(error); reportClientError(error, "", "app/global-error"); }, [error]);
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", background: "#070b22", color: "#fff", fontFamily: "system-ui, sans-serif", textAlign: "center", padding: 24 }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 600 }}>Something went wrong</div>
          <div style={{ fontSize: 14, opacity: 0.7, marginTop: 4 }}>Reload the page to carry on.</div>
          <button onClick={() => location.reload()} style={{ marginTop: 20, padding: "10px 24px", borderRadius: 999, border: 0, background: "#22c55e", color: "#06210f", fontWeight: 600, fontSize: 14 }}>Reload</button>
        </div>
      </body>
    </html>
  );
}
