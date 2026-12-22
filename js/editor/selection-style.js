// Gaya kotak seleksi di kanvas: garis tipis dan pegangan kotak kecil.
(function () {
  if (!window.fabric) return;
  var proto = fabric.Object.prototype;
  var original = proto._renderControls;
  proto._renderControls = function (ctx, styleOverride) {
    var child = styleOverride && styleOverride.forActiveSelection;
    var style = Object.assign({}, styleOverride, {
      borderColor: child ? 'rgba(24,24,27,0.3)' : '#18181b',
      borderScaleFactor: 1,
      cornerStyle: 'rect',
      cornerSize: 8,
      cornerColor: '#ffffff',
      cornerStrokeColor: '#18181b',
      transparentCorners: false
    });
    return original.call(this, ctx, style);
  };
})();
