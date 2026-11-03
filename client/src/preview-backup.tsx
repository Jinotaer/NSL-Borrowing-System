import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BackupPage } from './pages/backup/BackupPage';
import './index.css';

const queryClient = new QueryClient();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <div className="min-h-screen bg-white p-8">
        <div className="mx-auto max-w-[1400px]">
          <BackupPage />
        </div>
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
