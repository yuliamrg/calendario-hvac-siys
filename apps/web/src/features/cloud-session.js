import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { showFormErrors } from "../ui/dialogs.js";

// Autenticación cloud (inicio de sesión, alta y cierre de sesión). El estado del
// diálogo y el waiter pendiente viven en la clausura; app.js sólo aporta el toast.
export function createCloudSession({ showToast }) {
  let cloudAuthMode = "sign-in";
  let cloudAuthWaiter = null;

  function setCloudAuthMode(mode) {
    cloudAuthMode = mode === "sign-up" ? "sign-up" : "sign-in";
    const signUp = cloudAuthMode === "sign-up";
    dom.cloudAuthDialogTitle.textContent = signUp ? "Crear acceso a SIYS Sync" : "Conectar con SIYS Sync";
    dom.cloudAuthIntro.textContent = signUp
      ? "Crea una cuenta para que el cronograma pueda abrirse desde más de un equipo."
      : "Inicia sesión para acceder al cronograma guardado en Supabase.";
    dom.cloudAuthSubmitButton.textContent = signUp ? "Crear cuenta" : "Iniciar sesión";
    dom.cloudAuthModeButton.textContent = signUp ? "Ya tengo una cuenta" : "Crear una cuenta";
    dom.cloudAuthDisplayNameField.hidden = !signUp;
    dom.cloudAuthPassword.autocomplete = signUp ? "new-password" : "current-password";
  }

  function openCloudAuthDialog(message = "") {
    if (!dom.cloudAuthDialog) return;
    setCloudAuthMode(cloudAuthMode);
    showFormErrors(dom.cloudAuthErrors, message ? [message] : []);
    dom.cloudAuthDialog.hidden = false;
    if (!dom.cloudAuthDialog.open) dom.cloudAuthDialog.showModal();
    window.setTimeout(() => dom.cloudAuthEmail.focus(), 0);
  }

  function waitForCloudAuthentication() {
    openCloudAuthDialog();
    return new Promise((resolve, reject) => {
      cloudAuthWaiter = { resolve, reject };
    });
  }

  function openCloudPasswordDialog() {
    if (!dom.cloudPasswordDialog) return;
    const email = appState.cloudPersistence?.getUser()?.email;
    dom.cloudPasswordAccount.textContent = email ? `Cuenta: ${email}` : "";
    dom.cloudPasswordForm?.reset();
    showFormErrors(dom.cloudPasswordErrors, []);
    dom.cloudPasswordDialog.hidden = false;
    if (!dom.cloudPasswordDialog.open) dom.cloudPasswordDialog.showModal();
    window.setTimeout(() => dom.cloudPasswordCurrent?.focus(), 0);
  }

  function closeCloudPasswordDialog() {
    if (dom.cloudPasswordDialog?.open) dom.cloudPasswordDialog.close();
  }

  async function handleCloudPasswordSubmit(event) {
    event.preventDefault();
    if (!appState.cloudPersistence) return;
    const currentPassword = dom.cloudPasswordCurrent.value;
    const newPassword = dom.cloudPasswordNew.value;
    const confirmation = dom.cloudPasswordConfirm.value;
    const errors = [];
    if (!currentPassword || !newPassword || !confirmation) {
      errors.push("Completa la contraseña actual, la nueva y su confirmación.");
    } else if (newPassword.length < 6) {
      errors.push("La nueva contraseña debe tener al menos 6 caracteres.");
    } else if (newPassword !== confirmation) {
      errors.push("La confirmación no coincide con la nueva contraseña.");
    } else if (newPassword === currentPassword) {
      errors.push("La nueva contraseña debe ser diferente de la actual.");
    }
    if (errors.length) {
      showFormErrors(dom.cloudPasswordErrors, errors);
      return;
    }
    dom.cloudPasswordSubmitButton.disabled = true;
    showFormErrors(dom.cloudPasswordErrors, []);
    try {
      await appState.cloudPersistence.changePassword(currentPassword, newPassword);
      dom.cloudPasswordForm.reset();
      closeCloudPasswordDialog();
      showToast("Contraseña actualizada. Úsala la próxima vez que inicies sesión.", {
        duration: 9000
      });
    } catch (error) {
      showFormErrors(dom.cloudPasswordErrors, [error.message]);
    } finally {
      dom.cloudPasswordSubmitButton.disabled = false;
    }
  }

  async function handleCloudAuthSubmit(event) {
    event.preventDefault();
    if (!appState.cloudPersistence) return;
    const email = dom.cloudAuthEmail.value.trim();
    const password = dom.cloudAuthPassword.value;
    const displayName = dom.cloudAuthDisplayName.value.trim();
    if (!email || !password || (cloudAuthMode === "sign-up" && password.length < 6)) {
      showFormErrors(dom.cloudAuthErrors, ["Escribe un correo y una contraseña de al menos 6 caracteres."]);
      return;
    }
    dom.cloudAuthSubmitButton.disabled = true;
    showFormErrors(dom.cloudAuthErrors, []);
    try {
      const result = cloudAuthMode === "sign-up"
        ? await appState.cloudPersistence.signUp(email, password, displayName)
        : { session: await appState.cloudPersistence.signIn(email, password) };
      if (!result.session) {
        setCloudAuthMode("sign-in");
        showFormErrors(dom.cloudAuthErrors, [
          "La cuenta se creó. Revisa el correo de confirmación y luego inicia sesión."
        ]);
        return;
      }
      const waiter = cloudAuthWaiter;
      cloudAuthWaiter = null;
      dom.cloudAuthDialog.close();
      waiter?.resolve(result.session);
    } catch (error) {
      showFormErrors(dom.cloudAuthErrors, [error.message]);
    } finally {
      dom.cloudAuthSubmitButton.disabled = false;
    }
  }

  async function handleCloudSignOut() {
    if (!appState.cloudPersistence || !window.confirm("¿Cerrar sesión de Supabase en este equipo?")) return;
    await appState.cloudPersistence.signOut();
    window.location.reload();
  }

  function bindCloudSessionEvents() {
    dom.cloudAuthForm?.addEventListener("submit", handleCloudAuthSubmit);
    dom.cloudAuthModeButton?.addEventListener("click", () => {
      setCloudAuthMode(cloudAuthMode === "sign-up" ? "sign-in" : "sign-up");
      showFormErrors(dom.cloudAuthErrors, []);
    });
    dom.cloudChangePasswordButton?.addEventListener("click", openCloudPasswordDialog);
    dom.cloudPasswordForm?.addEventListener("submit", handleCloudPasswordSubmit);
    dom.cloudPasswordCancelButton?.addEventListener("click", closeCloudPasswordDialog);
    dom.cloudSignOutButton?.addEventListener("click", () => {
      handleCloudSignOut().catch((error) => showToast(`No se pudo cerrar sesión: ${error.message}`, { type: "error" }));
    });
  }

  return {
    waitForCloudAuthentication,
    bindCloudSessionEvents
  };
}
