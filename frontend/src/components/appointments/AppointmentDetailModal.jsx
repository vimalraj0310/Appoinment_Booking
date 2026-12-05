import { Modal } from '../ui/index.jsx';
import AppointmentDetail from './AppointmentDetail.jsx';

/**
 * Appointment details popup.
 *   <AppointmentDetailModal appointmentId={id | null} onClose={…} onChanged={reloadList} />
 */
export default function AppointmentDetailModal({ appointmentId, onClose, onChanged }) {
  return (
    <Modal open={Boolean(appointmentId)} onClose={onClose} title="Appointment details" size="lg">
      {appointmentId && <AppointmentDetail key={appointmentId} appointmentId={appointmentId} onChanged={onChanged} onDeleted={onClose} />}
    </Modal>
  );
}
