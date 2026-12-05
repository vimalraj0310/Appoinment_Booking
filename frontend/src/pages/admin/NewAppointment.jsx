import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import BookingWizard from '../../components/booking/BookingWizard.jsx';
import { PageHeader } from '../../components/ui/index.jsx';

/** The clinic books on behalf of a patient (phone call, walk-in). */
export default function NewAppointment() {
  return (
    <>
      <PageHeader
        title="New appointment"
        description="Book for a patient. Appointments created by the clinic are confirmed immediately, and the advance-booking limits do not apply."
        back={
          <Link to="/admin/appointments" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Appointments
          </Link>
        }
      />
      <BookingWizard mode="admin" />
    </>
  );
}
