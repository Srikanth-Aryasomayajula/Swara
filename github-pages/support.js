const toggle = document.querySelector("#toggle");
const answers = [...document.querySelectorAll(".faq details")];
function update() { if (toggle) toggle.textContent = answers.every(answer => answer.open) ? "Collapse all answers" : "Expand all answers"; }
toggle?.addEventListener("click", () => { const open = answers.some(answer => !answer.open); answers.forEach(answer => { answer.open = open; }); update(); });
answers.forEach(answer => answer.addEventListener("toggle", update));