import { ArrowLeft } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import AppointmentDetail from '../../components/appointments/AppointmentDetail.jsx';
import { Card } from '../../components/ui/index.jsx';

export default function AppointmentPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/my/appointments" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> My appointments
      </Link>
      <Card>
        <AppointmentDetail key={id} appointmentId={id} onDeleted={() => navigate('/my/appointments')} />
      </Card>
    </div>
  );
}
