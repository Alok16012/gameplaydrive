"use client";

import { useEffect } from "react";
import { CrashScreen, reportClientError } from "./components/ui";

// Anything that crashes outside a screen's own boundary (the app shell, the login screen, the admin console) lands
// here instead of leaving a blank page, and is reported like every other crash.
export default function AppError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => { console.error(error); reportClientError(error, "", "app/error"); }, [error]);
  return <div className="bg-[#070b22] text-white"><CrashScreen note="Reload the page to carry on." /></div>;
}
