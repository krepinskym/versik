import React from "react";
import { useVersik } from "@/context/VersikContext";
import { Button } from "@/components/ui/button";
import { BookOpen, Sparkles, Plus, Award, BarChart2, User, Play, Bookmark, type LucideIcon } from "lucide-react";

export function SimpleScreen({ title, description, icon: Icon, actionLabel, onAction }: {
  title: string;
  description: string;
  icon: LucideIcon;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="bg-white p-8 sm:p-12 rounded-3xl border border-slate-100 shadow-sm text-center max-w-2xl mx-auto my-12 space-y-6">
      <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-3xl mx-auto flex items-center justify-center border-2 border-emerald-200 shadow-inner">
        <Icon className="w-8 h-8" />
      </div>
      <div className="space-y-2">
        <h2 className="text-2xl sm:text-3xl font-black text-slate-800">{title}</h2>
        <p className="text-slate-500 max-w-md mx-auto">{description}</p>
      </div>
      {actionLabel && onAction && (
        <button
          onClick={onAction}
          className="bg-emerald-500 hover:bg-emerald-600 text-white font-bold px-8 py-3.5 rounded-2xl shadow-[0_4px_0_0_#047857] transform active:translate-y-1 transition"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
