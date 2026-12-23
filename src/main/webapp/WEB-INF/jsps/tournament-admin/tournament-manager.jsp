<%-- Hidden select preserved so existing JS callbacks that read #nameOfTournament continue to work --%>
<select id="nameOfTournament" class="d-none"></select>

<div class="card shadow flex-fill d-flex flex-column">
  <div class="card-header bg-body-secondary d-flex justify-content-between align-items-center">
    <span class="fw-semibold" id="tourTablesTitle">Tournament Tables</span>
    <button class="btn btn-sm btn-outline-secondary" onclick="exitTourMode()">Close</button>
  </div>
  <div class="card-body d-flex flex-column p-2 flex-fill min-h-0">
    <div id="saveTables" class="d-none">
      <div class="d-flex gap-1 flex-wrap">
        <button onclick="saveTables()" class="btn btn-outline-secondary btn-sm">Save Tables</button>
        <button onclick="downloadCurrentTables()" class="btn btn-outline-secondary btn-sm">Download</button>
        <button onclick="showCurrentTables()" class="btn btn-outline-secondary btn-sm">Show Tables</button>
        <button data-bs-toggle="modal" data-bs-target="#importTablesModal" class="btn btn-outline-primary btn-sm">Import</button>
        <button onclick="createTournamentTables()" class="btn btn-outline-success btn-sm">Create Rounds</button>
      </div>
    </div>
    <div id="tourPhaseActions" class="d-flex gap-2 flex-wrap align-items-center"></div>
    <div id="saveFinal" class="d-none">
      <div class="d-flex gap-1 flex-wrap mt-2">
        <button onclick="saveFinal()" class="btn btn-outline-secondary btn-sm">Save Seating</button>
        <button onclick="startSeeding()" class="btn btn-outline-secondary btn-sm">Start Seeding</button>
        <button onclick="startFinal()" class="btn btn-outline-success btn-sm">Start Final</button>
      </div>
    </div>
    <div id="finalStartedMsg" class="d-none alert alert-info mt-2">The final is in progress. Close it here once the admin has checked the scores.</div>
    <div id="tourPhaseMsg" class="d-none alert mt-2" role="status"></div>
    <div id="importTablesMsg" class="d-none alert mt-2"></div>
    <div id="createTablesError" class="d-none alert alert-danger mt-2"></div>
    <div id="tourRounds" class="flex-fill overflow-auto mt-2 min-h-0"></div>
    <div id="tourFinal" class="d-none flex-fill overflow-auto min-h-0">
      <div>
        <div class="card-body p-1">
          <span class="h4">Final Table Seating</span>
          <i class="bi bi-shuffle" onclick="shuffleSeeding()" title="Rotate the seating"></i>
          <p class="small text-muted mb-1">Table order, as agreed during the seating procedure. Separate from the seed order above.</p>
          <ul id="finalTable" class="border list-group sortableFinal" style="min-height: 38px"></ul>
        </div>
      </div>
    </div>
    <div id="finalSeeding" class="mt-2"></div>
  </div>
</div>

<div class="modal" id="importTablesModal" tabindex="-1" role="dialog" aria-labelledby="importTablesModalLabel" aria-hidden="true">
  <div class="modal-dialog modal-lg" role="document">
    <div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title" id="importTablesModalLabel">Import Tables from CSV</h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
      </div>
      <div class="modal-body">
        <p class="text-muted small">Paste CSV data with columns <code>Round</code>, <code>Table</code>, <code>Player</code>. The header row is required.</p>
        <textarea id="importTablesCsv" class="form-control font-monospace" rows="14" placeholder='"Round","Table","Player"&#10;"1","1","PlayerOne"&#10;"1","1","PlayerTwo"'></textarea>
        <div id="importTablesError" class="d-none alert alert-danger mt-2"></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancel</button>
        <button type="button" class="btn btn-primary" onclick="importTables()">Import</button>
      </div>
    </div>
  </div>
</div>

<div class="modal" id="recreateTableModal" tabindex="-1" role="dialog" aria-labelledby="recreateTableModalLabel" aria-hidden="true">
  <div class="modal-dialog modal-lg" role="document">
    <div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title" id="recreateTableModalLabel">Recreate Table</h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
      </div>
      <div class="modal-body">
        <div class="alert alert-danger">
          <strong>This is destructive and cannot be undone.</strong> The existing game
          <code id="recreateTableGameName"></code> and all of its data (turns, pool, VP) will be
          permanently deleted and replaced with a new game seated from the CSV below.
        </div>
        <p class="text-muted small">Paste CSV data with columns <code>Round</code>, <code>Table</code>, <code>Player</code> — every row must be for this round/table. The header row is required.</p>
        <textarea id="recreateTableCsv" class="form-control font-monospace" rows="8" placeholder='"Round","Table","Player"&#10;"1","1","PlayerOne"'></textarea>
        <div class="mt-3">
          <label for="recreateTableConfirm" class="form-label">Type <code id="recreateTableGameNameEcho"></code> to confirm:</label>
          <input type="text" id="recreateTableConfirm" class="form-control" autocomplete="off">
        </div>
        <div id="recreateTableError" class="d-none alert alert-danger mt-2"></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancel</button>
        <button type="button" id="recreateTableSubmit" class="btn btn-danger" disabled onclick="recreateTable()">Recreate Table</button>
      </div>
    </div>
  </div>
</div>
