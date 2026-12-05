const status = document.querySelector("#release-note");
if (status) {
  const platform = /Android/i.test(navigator.userAgent) ? "Android" : /iPhone|iPad/i.test(navigator.userAgent) ? "iOS" :
    /Windows/i.test(navigator.userAgent) ? "Windows" : "";
  if (platform) document.querySelector('[data-platform="' + platform + '"]')?.classList.add("primary");
}