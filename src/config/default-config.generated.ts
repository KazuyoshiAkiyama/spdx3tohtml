import type { ColumnConfig } from './schema.ts';

export const DEFAULT_CONFIG: ColumnConfig = {
  "version": 1,
  "tables": {
    "packages": {
      "pinned": true,
      "columns": {
        "name": {
          "level": "required",
          "width": 200
        },
        "spdxId": {
          "level": "required",
          "width": 260,
          "monospace": true
        },
        "type": {
          "level": "optional",
          "width": 220
        },
        "packageVersion": {
          "level": "required",
          "width": 210
        },
        "suppliedBy": {
          "level": "required"
        },
        "originatedBy": {
          "level": "recommended"
        },
        "downloadLocation": {
          "level": "recommended",
          "width": 260
        },
        "verifiedUsing": {
          "level": "recommended",
          "width": 190,
          "monospace": true
        },
        "homePage": {
          "level": "recommended",
          "width": 240
        },
        "hasConcludedLicense": {
          "level": "required",
          "width": 200
        },
        "hasDeclaredLicense": {
          "level": "required",
          "width": 200
        },
        "copyrightText": {
          "level": "required",
          "width": 260
        },
        "packageUrl": {
          "level": "recommended",
          "width": 240,
          "monospace": true
        },
        "cpe": {
          "width": 240,
          "monospace": true
        },
        "notice": {
          "width": 260
        },
        "comment": {
          "level": "optional",
          "width": 260
        },
        "primaryPurpose": {
          "level": "optional",
          "width": 210
        },
        "files": {
          "width": 120
        },
        "dependencyCount": {
          "width": 164
        },
        "dependencies": {
          "width": 260
        },
        "vulnerabilities": {
          "width": 340
        }
      }
    },
    "vulnerabilities": {
      "pinned": true,
      "columns": {
        "vulnerability": {
          "width": 180
        },
        "status": {
          "width": 180
        },
        "conflict": {
          "width": 200
        },
        "product": {
          "width": 240
        },
        "justification": {
          "width": 220
        },
        "details": {
          "width": 260
        },
        "comment": {
          "level": "optional",
          "width": 260
        },
        "assessments": {
          "width": 260
        },
        "source": {
          "width": 170
        },
        "spdxId": {
          "width": 260,
          "monospace": true
        }
      }
    },
    "files": {
      "pinned": true,
      "columns": {
        "name": {
          "level": "required",
          "width": 200
        },
        "kind": {
          "width": 90
        },
        "primaryPurpose": {
          "level": "optional",
          "width": 210
        },
        "package": {},
        "snippetFromFile": {
          "level": "optional",
          "width": 220
        },
        "contentType": {
          "level": "optional",
          "width": 130
        },
        "verifiedUsing": {
          "level": "optional",
          "width": 190,
          "monospace": true
        },
        "hasConcludedLicense": {
          "level": "optional",
          "width": 200
        },
        "hasDeclaredLicense": {
          "level": "optional",
          "width": 200
        },
        "copyrightText": {
          "level": "optional",
          "width": 260
        },
        "comment": {
          "level": "optional",
          "width": 260
        },
        "spdxId": {
          "level": "required",
          "width": 260,
          "monospace": true
        }
      }
    },
    "licenses": {
      "pinned": true,
      "columns": {
        "name": {
          "width": 200
        },
        "kind": {
          "width": 90
        },
        "text": {
          "level": "required",
          "width": 110
        },
        "comment": {
          "level": "optional",
          "width": 260
        },
        "usedBy": {
          "width": 90
        },
        "spdxId": {
          "level": "required",
          "width": 260,
          "monospace": true
        }
      }
    },
    "relationships": {
      "pinned": true,
      "columns": {
        "from": {
          "level": "required",
          "width": 220
        },
        "relationshipType": {
          "level": "required",
          "width": 180
        },
        "to": {
          "level": "optional",
          "width": 220
        },
        "scope": {
          "level": "optional",
          "width": 100
        },
        "type": {
          "level": "optional",
          "width": 220
        },
        "comment": {
          "level": "optional",
          "width": 260
        },
        "spdxId": {
          "level": "required",
          "width": 260,
          "monospace": true
        }
      }
    },
    "other": {
      "pinned": true,
      "columns": {
        "name": {
          "level": "optional",
          "width": 200
        },
        "type": {
          "level": "optional",
          "width": 220
        },
        "primaryPurpose": {
          "level": "optional",
          "width": 210
        },
        "profile": {
          "width": 140
        },
        "summary": {
          "width": 320
        },
        "comment": {
          "level": "optional",
          "width": 260
        },
        "spdxId": {
          "level": "required",
          "width": 260,
          "monospace": true
        }
      }
    }
  }
};
