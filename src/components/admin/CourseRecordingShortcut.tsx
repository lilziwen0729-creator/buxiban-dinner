"use client";

import { useEffect, useRef, useState } from "react";
import { MonitorDown, X } from "lucide-react";
import { COURSE_RECORDINGS_MANIFEST, COURSE_RECORDINGS_PATH } from "@/lib/adminLoginDestination";

type InstallPrompt = Event & {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
type InstallNavigator = Navigator & { install?: (options?: { manifest: string }) => Promise<unknown> };

export default function CourseRecordingShortcut({ standalone, disabled, className }: { standalone: boolean; disabled: boolean; className: string }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const capturePrompt = (event: Event) => { event.preventDefault(); setPrompt(event as InstallPrompt); };
    const handleInstalled = () => { setPrompt(null); setInstalled(true); };
    window.addEventListener("beforeinstallprompt", capturePrompt);
    window.addEventListener("appinstalled", handleInstalled);
    const link = standalone ? null : document.createElement("link");
    if (link) {
      link.rel = "manifest";
      link.href = COURSE_RECORDINGS_MANIFEST;
      document.head.appendChild(link);
    }
    const url = new URL(window.location.href);
    if (standalone && url.searchParams.get("shortcut") === "1") {
      url.searchParams.delete("shortcut");
      window.history.replaceState(window.history.state, "", url);
      dialog.current?.showModal();
    }
    return () => {
      link?.remove();
      window.removeEventListener("beforeinstallprompt", capturePrompt);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, [standalone]);

  const openFallback = () => {
    if (standalone) dialog.current?.showModal();
    else window.location.assign(`${COURSE_RECORDINGS_PATH}?shortcut=1`);
  };

  const install = async () => {
    if (installing || disabled) return;
    setInstalling(true);
    try {
      if (prompt) {
        setPrompt(null); // The browser prompt is single-use.
        await prompt.prompt();
        if ((await prompt.userChoice).outcome === "accepted") {
          setInstalled(true);
          dialog.current?.close();
        }
        return;
      }
      const browser = navigator as InstallNavigator;
      if (typeof browser.install === "function") {
        if (standalone) await browser.install();
        else await browser.install({ manifest: new URL(COURSE_RECORDINGS_MANIFEST, window.location.origin).href });
        setInstalled(true);
        dialog.current?.close();
        return;
      }
      openFallback();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) openFallback();
    } finally { setInstalling(false); }
  };

  return <>
    <button type="button" className={className} disabled={disabled || installing} onClick={() => void install()}>
      <MonitorDown size={16} aria-hidden="true" />新增桌面捷徑
    </button>
    {installed && <span role="status" className="text-sm text-emerald-700">已確認安裝</span>}
    {standalone && <dialog ref={dialog} aria-labelledby="recording-shortcut-title" className="fixed inset-0 m-auto max-w-[calc(100%-2rem)] rounded-lg border border-slate-200 bg-white p-5 text-slate-800 shadow-xl backdrop:bg-black/40 sm:w-[420px]">
      <div className="flex items-center justify-between gap-3">
        <h3 id="recording-shortcut-title" className="text-lg font-bold">新增桌面捷徑</h3>
        <form method="dialog"><button type="submit" className={className} aria-label="關閉桌面捷徑設定"><X size={17} /></button></form>
      </div>
      {prompt ? <button type="button" className={`${className} mt-4`} disabled={installing} onClick={() => void install()}><MonitorDown size={16} aria-hidden="true" />安裝方華課程錄影</button> : <div className="mt-4 space-y-3 text-sm leading-6 text-slate-700">
        <p>Chrome 右上角選單 →「投放、儲存和分享」→「將網頁安裝為應用程式」。</p>
        <p>已安裝但桌面沒有圖示？在 Chrome 開啟 <code>chrome://apps</code>，對「方華課程錄影」按右鍵，選「建立捷徑」。</p>
      </div>}
    </dialog>}
  </>;
}
