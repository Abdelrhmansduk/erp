import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './hospitality.css';
import { HospitalityApp } from './HospitalityApp';
import { initHospitalityBackgroundAndPwa } from './shared/hospBackgroundEngine';

initHospitalityBackgroundAndPwa();

const root = document.getElementById('hosp-root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <HospitalityApp />
    </StrictMode>
  );
}
