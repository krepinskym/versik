import React, { useState } from "react";
import { useVersik } from "@/context/VersikContext";
import {
  Home,
  BookOpen,
  Bookmark,
  BarChart2,
  User,
  Heart,
  Zap,
  Flame,
  Play,
  Award,
  BookMarked,
  CheckCircle2,
  RefreshCw,
  Plus,
  Sparkles,
  AlertTriangle
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

export function Navbar({ activeTab, setActiveTab }: { activeTab: string; setActiveTab: (tab: string) => void }) {
  const { syncStatus } = useVersik();

  const navItems = [
    { id: "domu", label: "Domů", icon: Home },
    { id: "uceni", label: "Učení", icon: BookOpen },
    { id: "verze", label: "Moje verše", icon: Bookmark },
    { id: "statistiky", label: "Statistiky", icon: BarChart2 },
    { id: "profil", label: "Profil", icon: User },
  ];

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex flex-col w-64 border-r border-slate-200 bg-white p-6 sticky top-0 h-screen shrink-0">
        <div className="flex items-center gap-3 px-2 mb-8">
          <div className="w-10 h-10 rounded-2xl bg-emerald-500 flex items-center justify-center text-white shadow-[0_4px_0_0_#388E3C] transform active:translate-y-1 transition">
            <Sparkles className="w-6 h-6" />
          </div>
          <span className="text-2xl font-black text-slate-800 tracking-tight">Veršík</span>
        </div>

        <nav className="space-y-2 flex-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-4 px-4 py-3 rounded-2xl font-bold transition ${
                  isActive
                    ? "bg-emerald-50 text-emerald-600 border-2 border-emerald-500 shadow-[0_2px_0_0_#10B981]"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 border-2 border-transparent"
                }`}
              >
                <Icon className={`w-5 h-5 ${isActive ? "text-emerald-600" : "text-slate-500"}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {syncStatus === "error" && (
          <div className="mb-4 p-3 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-900 text-xs shadow-sm">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-amber-950">Ukládání dat selhalo</p>
                <p className="text-[11px] leading-snug text-amber-900">
                  Tvoje poslední změny nejsou bezpečně uložené v tomto prohlížeči. Nepokračuj v procvičování, dokud problém nevyřešíš.
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="pt-4 border-t border-slate-100 text-xs text-slate-400 text-center">
          Veršík • Etapa 1
        </div>
      </aside>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 px-4 py-2 z-50 flex flex-col shadow-lg">
        {syncStatus === "error" && (
          <div className="mb-2 p-2 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <div className="leading-tight">
              <span className="font-bold">Ukládání dat selhalo</span>. Změny nejsou uloženy.
            </div>
          </div>
        )}
        <div className="flex justify-around items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center py-1 px-3 rounded-xl transition ${
                  isActive ? "text-emerald-600 font-bold" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <Icon className={`w-6 h-6 ${isActive ? "text-emerald-500" : "text-slate-400"}`} />
                <span className="text-[10px] mt-1">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
