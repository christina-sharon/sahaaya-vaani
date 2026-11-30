import { AppProvider } from './state/AppContext';
import { DoctorApp } from './views/doctor/DoctorApp';
import { PatientView } from './views/patient/PatientView';

function parseRoute(): { role: 'doctor' } | { role: 'patient'; sessionCode: string; token: string } {
  const pathname = window.location.pathname;
  const match = pathname.match(/^\/p\/([A-Za-z0-9]+)\/?$/);
  if (match) {
    const params = new URLSearchParams(window.location.search);
    return {
      role: 'patient',
      sessionCode: match[1].toUpperCase(),
      token: params.get('t') || '',
    };
  }
  return { role: 'doctor' };
}

export default function App() {
  const route = parseRoute();

  return (
    <AppProvider>
      {route.role === 'patient' ? (
        <PatientView sessionCode={route.sessionCode} patientToken={route.token} />
      ) : (
        <DoctorApp />
      )}
    </AppProvider>
  );
}
