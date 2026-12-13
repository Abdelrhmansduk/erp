import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './hospitality.css';
import { HospitalityApp } from './HospitalityApp';

const root = document.getElementById('hosp-root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <HospitalityApp />
    </StrictMode>
  );
}
