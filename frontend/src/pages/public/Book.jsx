import BookingWizard from '../../components/booking/BookingWizard.jsx';

export default function Book() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Book an appointment</h1>
      <p className="mb-6 mt-1 text-sm text-slate-600">Choose a service, pick a doctor and a time that suits you.</p>
      <BookingWizard mode="patient" />
    </div>
  );
}
