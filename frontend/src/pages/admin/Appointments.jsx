import { CalendarPlus } from 'lucide-react';
import AppointmentsList from '../../components/appointments/AppointmentsList.jsx';
import { Button, PageHeader } from '../../components/ui/index.jsx';

export default function Appointments() {
  return (
    <>
      <PageHeader
        title="Appointments"
        description="Every booking in the clinic. Open a row to confirm, reschedule, cancel or complete it."
        actions={<Button to="/admin/appointments/new" icon={CalendarPlus}>New appointment</Button>}
      />
      <AppointmentsList emptyAction={<Button to="/admin/appointments/new" size="sm" icon={CalendarPlus}>New appointment</Button>} />
    </>
  );
}
