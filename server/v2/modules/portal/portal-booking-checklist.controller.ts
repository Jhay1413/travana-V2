import { handleAuthed } from './portal-handlers';
import { portalBookingChecklistService } from './portal-booking-checklist.service';

export const portalBookingChecklistController = {
  get: handleAuthed('Failed to load the booking checklist', async (req, res) => {
    res.json(await portalBookingChecklistService.get(req.portalClient.clientId, String(req.params.id)));
  }),
};
