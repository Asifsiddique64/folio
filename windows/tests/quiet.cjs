// The desktop tests load this before Folio. Their windows make no sound, stay off the screen
// and leave the keyboard to whoever is using the PC.
const { app, BrowserWindow } = require('electron')
app.commandLine.appendSwitch('mute-audio')
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
BrowserWindow.prototype.show = function () {
  this.setPosition(-20000, 0)
  this.setSkipTaskbar(true)
  this.showInactive()
}
BrowserWindow.prototype.focus = () => {}
