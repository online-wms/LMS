import iconUrl from './update-icon.png'
import {digest,pinRequired} from './supervisor.js'

let startupCheck
let availableVersion
function displayAvailability(version) {
  availableVersion = version
  const button = document.querySelector('#checkUpdate')
  if (!button) return
  button.classList.toggle('update-available', Boolean(version))
  button.title = version ? 'LMS v'+version+' is available' : 'Check for updates'
  button.setAttribute('aria-label', version ? 'Updates, '+button.title : 'Updates')
}

export function bindUpdates(state, version) {
  const desktop = globalThis.staffingDesktop
  if (!desktop?.update) return
  const button = document.createElement('button')
  button.id = 'checkUpdate'
  button.className = 'theme-toggle updates-button'
  button.title = 'Check for updates'
  button.setAttribute('aria-haspopup', 'dialog')
  const icon = document.createElement('img')
  icon.src = iconUrl
  icon.alt = ''
  icon.width = icon.height = 18
  button.append(icon,'Updates')
  document.querySelector('#themeToggle').before(button)
  displayAvailability(availableVersion)
  if (!startupCheck && desktop.checkForUpdates) {
    startupCheck = desktop.checkForUpdates().then(displayAvailability).catch(() => {
      // Offline startup should never interrupt attendance work.
    })
  }
  button.onclick = () => {
    const site = state.settings.selectedSite
    const record = state.clocks?.[site]?.pin
    const dialog = document.createElement('dialog')
    dialog.className = 'updates-dialog'
    dialog.setAttribute('aria-labelledby','updateTitle')
    dialog.innerHTML = `<form>
      <h2 id="updateTitle">LMS updates</h2>
      <p>Installed version ${version}</p>
      ${availableVersion ? '<p>Available version v'+availableVersion+'</p>' : ''}
      <label><span></span><input type="password" inputmode="numeric" autocomplete="off" required autofocus></label>
      <p role="status" aria-live="polite"></p>
      <footer><button type="button" class="secondary">Close</button>
      <button type="submit" class="primary">Check for updates</button></footer>
    </form>`
    const form = dialog.querySelector('form')
    const input = form.querySelector('input')
    const status = form.querySelector('[role=status]')
    const submit = form.querySelector('[type=submit]')
    const close = form.querySelector('[type=button]')
    form.querySelector('span').textContent = site+' supervisor PIN'
    if (!pinRequired) input.parentElement.remove()
    else if (!record) {
      input.disabled = submit.hidden = input.parentElement.hidden = true
      status.textContent = 'Set the supervisor PIN for '+site+' in Clock reports before checking for updates.'
    }
    close.onclick = () => dialog.close()
    dialog.onclose = () => dialog.remove()
    dialog.oncancel = e => { if (submit.disabled) e.preventDefault() }
    form.onsubmit = async e => {
      e.preventDefault()
      if (submit.disabled || (pinRequired && !record)) return
      submit.disabled = close.disabled = true
      const pin = input.value
      input.value = ''
      try {
        if (pinRequired && await digest(pin, record.salt) !== record.hash) {
          status.textContent = 'Incorrect supervisor PIN. Try again.'
          input.focus()
          return
        }
        status.textContent = 'Checking GitHub for updates…'
        const result = await desktop.update()
        if (result === 'LMS is up to date.') displayAvailability(null)
        status.textContent = result || 'Opening Windows Installer…'
        submit.hidden = true
        if (pinRequired) input.parentElement.hidden = true
      } catch (error) {
        status.textContent = error.message
      } finally {
        submit.disabled = close.disabled = false
      }
    }
    document.body.append(dialog)
    dialog.showModal()
  }
}
