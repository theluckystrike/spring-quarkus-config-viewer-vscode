'use strict';
module.exports = {
  prefix: 'zovoSpringview',
  triesKey: 'zovoSpringview.proTrial',
  slot: '#protools',
  tools: [
    { id: 'auditSpringConfig', title: 'Audit Spring & Quarkus security', command: 'zovoSpringview.auditSpringConfig' },
    { id: 'diffSpringConfigs', title: 'Compare two Spring/Quarkus configs', command: 'zovoSpringview.diffSpringConfigs' },
    { id: 'exportSpringInventory', title: 'Export Spring & Quarkus inventory', command: 'zovoSpringview.exportSpringInventory' },
  ],
};
