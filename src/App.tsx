import React, { useState } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { VersikProvider } from "@/context/VersikContext";
import { Navbar } from "@/components/Navbar";
import { HomeScreen } from "@/components/HomeScreen";
import { VersesScreen } from "@/components/VersesScreen";
import { LearningScreen } from "@/components/LearningScreen";
import { StatsScreen } from "@/components/StatsScreen";
import { SimpleScreen } from "@/components/SimpleScreen";
import { ProfileScreen } from "@/components/ProfileScreen";
import { BarChart2, User } from "lucide-react";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

function MainLayout() {
  const [activeTab, setActiveTab] = useState("domu");
  const [practiceVerseId, setPracticeVerseId] = useState<string | null>(null);

  const handleStartIndividualPractice = (verseId: string) => {
    setPracticeVerseId(verseId);
    setActiveTab("uceni");
  };

  const handleExitIndividual = () => {
    setPracticeVerseId(null);
    setActiveTab("verze");
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row text-slate-900 font-sans">
      <Navbar activeTab={activeTab} setActiveTab={setActiveTab} />
      
      <main className="flex-1 p-4 sm:p-8 max-w-6xl mx-auto w-full">
        {activeTab === "domu" && <HomeScreen setActiveTab={setActiveTab} />}
        {activeTab === "uceni" && (
          <LearningScreen
            setActiveTab={setActiveTab}
            targetVerseId={practiceVerseId}
            onExitIndividual={handleExitIndividual}
          />
        )}
        {activeTab === "verze" && (
          <VersesScreen
            onStartIndividualPractice={handleStartIndividualPractice}
          />
        )}
        {activeTab === "statistiky" && <StatsScreen />}
        {activeTab === "profil" && <ProfileScreen />}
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
