import React, { useState } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { VersikProvider } from "@/context/VersikContext";
import { Navbar } from "@/components/Navbar";
import { HomeScreen } from "@/components/HomeScreen";
import { SimpleScreen } from "@/components/SimpleScreen";
import { BookOpen, Bookmark, BarChart2, User } from "lucide-react";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

function MainLayout() {
  const [activeTab, setActiveTab] = useState("domu");

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row text-slate-900 font-sans">
      <Navbar activeTab={activeTab} setActiveTab={setActiveTab} />
      
      <main className="flex-1 p-4 sm:p-8 max-w-6xl mx-auto w-full">
        {activeTab === "domu" && <HomeScreen setActiveTab={setActiveTab} />}
        {activeTab === "uceni" && (
          <SimpleScreen
            title="Učení a procvičování"
            description="Zde bude probíhat interaktivní procvičování veršů (kvízy, doplňování slov, flashcards). Připravuje se v další etapě!"
            icon={BookOpen}
            actionLabel="Zpět na domů"
            onAction={() => setActiveTab("domu")}
          />
        )}
        {activeTab === "verze" && (
          <SimpleScreen
            title="Moje verše"
            description="Správa vašich uložených biblických veršů, přidávání nových a filtrování podle kategorií."
            icon={Bookmark}
            actionLabel="Přejít na učení"
            onAction={() => setActiveTab("uceni")}
          />
        )}
        {activeTab === "statistiky" && (
          <SimpleScreen
            title="Statistiky a pokrok"
            description="Detailní přehled o vašem učení, statistiky zvládnutí veršů a historie úspěšnosti."
            icon={BarChart2}
            actionLabel="Zpět na domů"
            onAction={() => setActiveTab("domu")}
          />
        )}
        {activeTab === "profil" && (
          <SimpleScreen
            title="Uživatelský profil"
            description="Nastavení účtu, správa srdíček, denních cílů a synchronizace dat."
            icon={User}
            actionLabel="Zpět na domů"
            onAction={() => setActiveTab("domu")}
          />
        )}
      </main>
    </div>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <VersikProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<MainLayout />} />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </VersikProvider>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
