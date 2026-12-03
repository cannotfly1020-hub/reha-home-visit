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
});
