// Komendy bota działają tylko, gdy są CAŁĄ wiadomością. „anuluj montaż u Mazura” to zwykła wiadomość, a nie skasowanie szkicu oferty.
const cala = (slowa: string) => new RegExp(`^/?(?:${slowa})\\s*[.!]*$`, 'i');
export const KOMENDA = {
  anuluj: cala('(?:anuluj|stop)(?:\\s+(?:to|tę|te|tą|ten))?(?:\\s+(?:ofertę|oferte|szkic|wycenę|wycene))?'),
  nowa: cala('nowa(?:\\s+(?:oferta|wycena))?'),
  oferta: cala('oferta'),
};
