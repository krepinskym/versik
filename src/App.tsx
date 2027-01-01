import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from '@/components/ui/sonner';
import { SessionProvider } from '@/context/StudyContext';
import Index from '@/pages/Index';
import { AuthCallback, Login, Recovery } from '@/pages/Auth';
import { Library } from '@/pages/Library';
import { Practice } from '@/pages/Practice';
import { Statistics } from '@/pages/Statistics';
import { Settings } from '@/pages/Settings';
import { Workspace } from '@/components/Workspace';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';
import './App.css';

export default function App() {
  return <SessionProvider><AppErrorBoundary><BrowserRouter><Routes>
    <Route path="/prihlaseni" element={<Login/>}/>
    <Route path="/auth/callback" element={<AuthCallback/>}/>
    <Route path="/obnovit-heslo" element={<Recovery/>}/>
    <Route element={<Workspace/>}>
      <Route index element={<Index/>}/>
      <Route path="verze" element={<Library/>}/>
      <Route path="procvicovani" element={<Practice/>}/>
      <Route path="statistiky" element={<Statistics/>}/>
      <Route path="profil" element={<Settings/>}/>
    </Route>
    <Route path="*" element={<Navigate to="/" replace/>}/>
  </Routes><Toaster position="top-right" richColors/></BrowserRouter></AppErrorBoundary></SessionProvider>;
}
