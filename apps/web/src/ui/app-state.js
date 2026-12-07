// Estado transversal de la aplicación web. Los campos que dependen de core
// (p. ej. appDocument) los inicializa app.js al arrancar.
export const appState = {
  appDocument: null,
  database: null,
  selectedActivityIds: new Set(),
  catalogTab: "sites",
  dragContext: null,
  pendingDrop: null,
  activeDrawer: null,
  calendarFocusDate: null,
  mobileAgendaDate: null,
  storageAvailable: true,
  hasEditControl: false,
  cloudPersistence: null
};
