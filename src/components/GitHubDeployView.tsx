import React from 'react';
import { CheckCircle2, Github, Smartphone } from 'lucide-react';

export const GitHubDeployView: React.FC = () => {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 pb-24 md:pb-12">
      <div className="border-b border-slate-800 pb-5">
        <p className="text-xs font-medium text-[#00A859]">
          Directe Hosting & Mobiele Toegang
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white mt-1">
          Hosten op GitHub Pages & Spelen op iPhone
        </h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          Deze applicatie is volledig statisch gebouwd en klaar voor directe publicatie op GitHub Pages zonder eigen server.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-2xl bg-[#121A26] border border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Github className="w-5 h-5 text-[#F4C430]" />
            <h2 className="font-display text-2xl font-bold text-white">
              GitHub Pages Stappenplan
            </h2>
          </div>

          <ol className="space-y-3 text-sm text-slate-300">
            <li className="flex gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#00A859] shrink-0 mt-0.5" />
              <span>
                Relatieve paden (<code className="font-mono-num text-xs text-white">base: &apos;./&apos;</code>) en de automatische GitHub Actions workflow zijn al ingebouwd in het project.
              </span>
            </li>
            <li className="flex gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#00A859] shrink-0 mt-0.5" />
              <span>
                Push deze repository naar je GitHub-account op de branch <code className="font-mono-num text-xs text-white">main</code>.
              </span>
            </li>
            <li className="flex gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#00A859] shrink-0 mt-0.5" />
              <span>
                Open op GitHub <strong className="text-white">Settings → Pages</strong> en kies bij Source voor <strong className="text-white">GitHub Actions</strong>. De directe speellink verschijnt binnen 1 minuut.
              </span>
            </li>
          </ol>
        </div>

        <div className="rounded-2xl bg-[#121A26] border border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-[#00A859]" />
            <h2 className="font-display text-2xl font-bold text-white">
              Direct Spelen op iPhone
            </h2>
          </div>

          <ol className="space-y-3 text-sm text-slate-300">
            <li className="flex gap-2.5">
              <span className="font-mono-num font-bold text-[#F4C430]">1.</span>
              <span>
                Open de GitHub Pages-link in <strong className="text-white">Safari op iPhone</strong> (werkt in zowel staand als liggend formaat).
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="font-mono-num font-bold text-[#F4C430]">2.</span>
              <span>
                Tik onderaan op het <strong className="text-white">Deel-icoon</strong> en kies <strong className="text-white">Zet op beginscherm</strong> om het spel als volledige app zonder browserbalk te starten.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="font-mono-num font-bold text-[#F4C430]">3.</span>
              <span>
                Gebruik links de virtuele duimjoystick en rechts de knoppen voor <strong className="text-white">PASS, STEEK, TACKLE, SCHOT</strong> en <strong className="text-white">SPRINT</strong>.
              </span>
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
};
