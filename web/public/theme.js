// apply the saved theme before first paint, so the wrong colours never flash
try { var t = (localStorage.getItem("nemotron-workbench-theme") || "").replace(/"/g, ""); if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t); } catch (e) {}
