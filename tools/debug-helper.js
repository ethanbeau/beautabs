/**
 * Tab Stasis Developer Debug Tools
 * Paste this script into the Extension Service Worker Console.
 */

(function () {
  window.tabStasis = {
    /**
     * Print a formatted table of all open tabs and their alarm status.
     */
    async status() {
      try {
        const tabs = await chrome.tabs.query({});
        const alarms = await chrome.alarms.getAll();

        console.log(
          "%c--- Tab Stasis Diagnostics ---",
          "color: #ffbf00; font-weight: bold; font-size: 1.1em;",
        );

        const rows = tabs.map((tab) => {
          const alarmName = `tabstasis-idle-${tab.id}`;
          const alarm = alarms.find((a) => a.name === alarmName);
          let alarmStatus = "None";
          if (alarm) {
            const remaining = Math.round((alarm.scheduledTime - Date.now()) / 1000);
            alarmStatus = `Pending (${remaining}s remaining)`;
          }

          return {
            "Tab ID": tab.id,
            "Active": tab.active,
            "Pinned": tab.pinned,
            "Discarded": tab.discarded,
            "Alarm": alarmStatus,
            "Title": tab.title || tab.url,
          };
        });

        console.table(rows);
      } catch (error) {
        console.error("Failed to fetch diagnostics:", error);
      }
    },

    /**
     * Instantly trigger the hibernation flow for a specific tab ID.
     */
    forceHibernate(tabId) {
      const alarmName = `tabstasis-idle-${tabId}`;
      console.log(`%c[DEBUG] Dispatched simulated alarm: ${alarmName}`, "color: #ffbf00;");
      chrome.alarms.onAlarm.dispatch({ name: alarmName });
    },

    /**
     * Instantly hibernate all non-active, non-exempt background tabs.
     */
    async hibernateAll() {
      try {
        const tabs = await chrome.tabs.query({ active: false });
        let count = 0;
        for (const tab of tabs) {
          if (tab.id !== undefined && !tab.discarded) {
            const alarmName = `tabstasis-idle-${tab.id}`;
            chrome.alarms.onAlarm.dispatch({ name: alarmName });
            count++;
          }
        }
        console.log(
          `%c[DEBUG] Simulating alarm triggers for ${count} background tabs.`,
          "color: #ffbf00;",
        );
      } catch (error) {
        console.error("Failed to run bulk hibernation:", error);
      }
    },

    /**
     * Help instructions
     */
    help() {
      console.log("%cTab Stasis Debug Helper Commands:", "font-weight: bold; color: #ffbf00;");
      console.log("  tabStasis.status()           - Show detailed table of all tabs and pending alarms");
      console.log("  tabStasis.forceHibernate(id) - Force the hibernation alarm to fire for a specific tab ID");
      console.log("  tabStasis.hibernateAll()     - Trigger the hibernation alarm for all background tabs");
      console.log("  tabStasis.help()             - Show this help menu");
    },
  };

  // Run introduction
  window.tabStasis.help();
  window.tabStasis.status();
})();
