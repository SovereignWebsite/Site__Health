// A local appearance override for this page. Nothing is written to storage.
const system = matchMedia('(prefers-color-scheme: dark)')
const buttons = document.querySelectorAll('[data-appearance-choice]')
function show(mode) {
  for (const button of buttons) button.setAttribute('aria-pressed',String(button.dataset.appearanceChoice === mode))
}
for (const button of buttons) button.addEventListener('click',()=>{
  document.documentElement.dataset.appearance = button.dataset.appearanceChoice
  show(button.dataset.appearanceChoice)
})
function follow(){
  if (!document.documentElement.dataset.appearance) show(system.matches?'dark':'light')
}
system.addEventListener('change',follow)
follow()
for(const group of document.querySelectorAll('.switcher')) group.hidden=false
