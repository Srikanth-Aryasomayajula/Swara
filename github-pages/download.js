const platform = /Android/i.test(navigator.userAgent) ? "android"
  : /iPhone|iPad/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "ios"
  : /Windows/i.test(navigator.userAgent) ? "windows"
  : /Macintosh|Mac OS X/i.test(navigator.userAgent) ? "mac" : "";
const matchingCard = location.hash === "#iphone"
  ? document.getElementById("iphone")
  : document.querySelector('[data-platform="' + platform + '"]');
if (matchingCard instanceof HTMLDetailsElement) matchingCard.open = true;
