import AppointmentsList from '../../components/appointments/AppointmentsList.jsx';
import { PageHeader } from '../../components/ui/index.jsx';

export default function DoctorAppointments() {
  return (
    <>
      <PageHeader title="My appointments" description="Appointments assigned to you, past and upcoming. Open a row to confirm it or record the outcome." />
      <AppointmentsList hideColumns={['doctor']} />
    </>
  );
}
