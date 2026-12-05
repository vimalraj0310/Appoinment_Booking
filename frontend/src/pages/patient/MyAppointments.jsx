import { CalendarPlus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import AppointmentsList from '../../components/appointments/AppointmentsList.jsx';
import { Button, PageHeader } from '../../components/ui/index.jsx';

export default function MyAppointments() {
  const navigate = useNavigate();
  return (
    <>
      <PageHeader
        title="My appointments"
        description="Your upcoming visits and booking history. Open an appointment to reschedule or cancel it."
        actions={<Button to="/book" icon={CalendarPlus}>Book appointment</Button>}
      />
      <AppointmentsList
        hideColumns={['patient']}
        onRowClick={(a) => navigate(`/my/appointments/${a.id}`)}
        emptyAction={<Button to="/book" size="sm" icon={CalendarPlus}>Book your first appointment</Button>}
      />
    </>
  );
}
