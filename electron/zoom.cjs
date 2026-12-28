module.exports = function attachZoom(contents) {
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !input.control || input.alt || input.meta) return
    const direction = ['+', '='].includes(input.key) || input.code === 'NumpadAdd' ? 1 :
      input.key === '-' || input.code === 'NumpadSubtract' ? -1 :
      input.key === '0' ? 0 : null
    if (direction === null) return
    event.preventDefault()
    const level = direction ? Math.round(contents.getZoomFactor()*10) + direction : 10
    contents.setZoomFactor(Math.min(20, Math.max(5, level))/10)
  })
}
