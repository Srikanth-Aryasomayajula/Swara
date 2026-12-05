const signal = document.querySelector(".signal");
if (signal) for (const height of [18,30,45,68,88,56,33,45,70,100,86,62,34,20,46,74,58,33,17]) {
  const bar = document.createElement("span");
  bar.style.height = height + "%";
  signal.append(bar);
}