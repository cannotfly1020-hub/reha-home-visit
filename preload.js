"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  isElectron: true,
  getInitialPatientData() {
    return ipcRenderer.invoke("get-initial-patient-data");
  },
  onPatientDataReceived(callback) {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on("patient-data-received", listener);
    return () => ipcRenderer.removeListener("patient-data-received", listener);
  },
  printReport() {
    return ipcRenderer.invoke("print-report");
  },
  savePdf(payload) {
    return ipcRenderer.invoke("save-pdf", payload);
  },
  getDefaultSyncPdfFolder() {
    return ipcRenderer.invoke("get-default-sync-pdf-folder");
  },
  selectSyncPdfFolder() {
    return ipcRenderer.invoke("select-sync-pdf-folder");
  },
  openSyncPdfFolder(folder) {
    return ipcRenderer.invoke("open-sync-pdf-folder", folder);
  },
  saveLedgerPdf(meta) {
    return ipcRenderer.invoke("save-ledger-pdf", meta);
  },
  selectBackupFolder() {
    return ipcRenderer.invoke("select-backup-folder");
  },
  saveAutoBackup(folder, payload) {
    return ipcRenderer.invoke("save-auto-backup", folder, payload);
  },
  listAutoBackups() {
    return ipcRenderer.invoke("list-auto-backups");
  },
  loadAutoBackup(fileName) {
    return ipcRenderer.invoke("load-auto-backup", fileName);
  },
  openAutoBackupFolder() {
    return ipcRenderer.invoke("open-auto-backup-folder");
  },
  encryptionAvailable() {
    return ipcRenderer.invoke("encryption-available");
  },
  encryptSensitiveData(plain) {
    return ipcRenderer.invoke("encrypt-sensitive-data", plain);
  },
  decryptSensitiveData(envelope) {
    return ipcRenderer.invoke("decrypt-sensitive-data", envelope);
  },
});
