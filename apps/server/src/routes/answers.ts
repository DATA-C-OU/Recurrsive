/**
 * What each operation of the API answers.
 *
 * Generated from the routes by apps/server/scripts/answers.mjs; do not edit.
 */

/** What an operation answers with one status. */
export interface Answer {
  /** The kinds of content it may be; none when there is nothing in it. */
  readonly media?: readonly string[];
  /** The JSON Schema of what it holds, the shapes below referred to by name; none when it is a file. An error with none is the one every error is (ErrorResponse). */
  readonly schema?: Readonly<Record<string, unknown>>;
  /** Of an error: the reasons it may give, as its code. */
  readonly codes?: readonly string[];
}

/** By operation, then by status. */
export const ANSWERS: Readonly<Record<string, Readonly<Record<string, Answer>>>> = {
 "DELETE /api/v1/agents/:id": {
  "204": {},
  "404": {}
 },
 "DELETE /api/v1/api-keys/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "id": {
        "type": "string"
       }
      },
      "required": [
       "id"
      ]
     },
     "message": {
      "type": "string"
     }
    },
    "required": [
     "data",
     "message"
    ]
   }
  },
  "404": {}
 },
 "DELETE /api/v1/ask/conversations/:id": {
  "204": {},
  "404": {
   "codes": [
    "UNKNOWN_CONVERSATION"
   ]
  }
 },
 "DELETE /api/v1/auth/sessions/:id": {
  "204": {},
  "404": {}
 },
 "DELETE /api/v1/connections/accounts": {
  "204": {},
  "400": {
   "codes": [
    "NOT_CONNECTABLE"
   ]
  },
  "404": {}
 },
 "DELETE /api/v1/git-credentials/:host": {
  "204": {},
  "404": {}
 },
 "DELETE /api/v1/invites/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "id": {
        "type": "string"
       }
      },
      "required": [
       "id"
      ]
     },
     "message": {
      "type": "string"
     }
    },
    "required": [
     "data",
     "message"
    ]
   }
  },
  "404": {}
 },
 "DELETE /api/v1/model": {
  "204": {},
  "404": {},
  "409": {
   "codes": [
    "SET_BY_ENVIRONMENT"
   ]
  }
 },
 "DELETE /api/v1/production/source": {
  "204": {},
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_PRODUCTION_SOURCE",
    "NO_PROJECT",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "DELETE /api/v1/projects/:id": {
  "204": {},
  "404": {},
  "409": {
   "codes": [
    "ANALYSIS_RUNNING"
   ]
  }
 },
 "DELETE /api/v1/push-hook": {
  "204": {},
  "404": {}
 },
 "DELETE /api/v1/schedules/:id": {
  "204": {},
  "404": {}
 },
 "DELETE /api/v1/sso/providers/:id": {
  "204": {},
  "404": {},
  "409": {
   "codes": [
    "LAST_ADMIN"
   ]
  }
 },
 "DELETE /api/v1/users/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "id": {
        "type": "string"
       }
      },
      "required": [
       "id"
      ]
     },
     "message": {
      "type": "string"
     }
    },
    "required": [
     "data",
     "message"
    ]
   }
  },
  "404": {},
  "409": {
   "codes": [
    "LAST_ADMIN",
    "OWN_ACCOUNT"
   ]
  }
 },
 "DELETE /api/v1/users/:id/sessions": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "revoked": {
        "type": "number"
       }
      },
      "required": [
       "revoked"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "404": {}
 },
 "DELETE /api/v1/webhooks/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "id": {
        "type": "string"
       },
       "deleted": {
        "type": "boolean"
       }
      },
      "required": [
       "id",
       "deleted"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "404": {}
 },
 "GET /.well-known/oauth-authorization-server": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "issuer": {
      "type": "string"
     },
     "authorization_endpoint": {
      "type": "string"
     },
     "token_endpoint": {
      "type": "string"
     },
     "registration_endpoint": {
      "type": "string"
     },
     "revocation_endpoint": {
      "type": "string"
     },
     "response_types_supported": {
      "type": "array",
      "items": {
       "type": "string"
      }
     },
     "grant_types_supported": {
      "type": "array",
      "items": {
       "type": "string"
      }
     },
     "code_challenge_methods_supported": {
      "type": "array",
      "items": {
       "type": "string"
      }
     },
     "token_endpoint_auth_methods_supported": {
      "type": "array",
      "items": {
       "type": "string"
      }
     },
     "revocation_endpoint_auth_methods_supported": {
      "type": "array",
      "items": {
       "type": "string"
      }
     },
     "client_id_metadata_document_supported": {
      "type": "boolean"
     },
     "authorization_response_iss_parameter_supported": {
      "type": "boolean"
     }
    },
    "required": [
     "issuer",
     "authorization_endpoint",
     "token_endpoint",
     "registration_endpoint",
     "revocation_endpoint",
     "response_types_supported",
     "grant_types_supported",
     "code_challenge_methods_supported",
     "token_endpoint_auth_methods_supported",
     "revocation_endpoint_auth_methods_supported",
     "client_id_metadata_document_supported",
     "authorization_response_iss_parameter_supported"
    ]
   }
  },
  "404": {}
 },
 "GET /.well-known/oauth-protected-resource/mcp": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "resource": {
      "type": "string"
     },
     "authorization_servers": {
      "type": "array",
      "items": {
       "type": "string"
      }
     },
     "bearer_methods_supported": {
      "type": "array",
      "items": {
       "type": "string"
      }
     },
     "resource_name": {
      "type": "string"
     }
    },
    "required": [
     "resource",
     "authorization_servers",
     "bearer_methods_supported",
     "resource_name"
    ]
   }
  },
  "404": {}
 },
 "GET /api/docs": {
  "200": {
   "media": [
    "text/html"
   ]
  }
 },
 "GET /api/v1/agents": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/ShownAgent"
      }
     }
    },
    "required": [
     "data"
    ]
   }
  }
 },
 "GET /api/v1/analysis/brief": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "anyOf": [
       {
        "type": "null"
       },
       {
        "type": "object",
        "properties": {
         "start_with": {
          "type": "array",
          "items": {
           "$ref": "#/components/schemas/BriefedOpportunity"
          }
         },
         "likely_noise": {
          "type": "array",
          "items": {
           "$ref": "#/components/schemas/BriefedOpportunity"
          }
         },
         "summary": {
          "type": "string",
          "description": "The state of the project as the analysis shows it, and what changed since the previous one."
         },
         "health": {
          "type": "string",
          "description": "What drives the health index and what would move it most."
         },
         "model": {
          "type": "string"
         },
         "generated_at": {
          "type": "string"
         },
         "input_hash": {
          "type": "string",
          "description": "SHA-256 of everything the model was given; the brief is reused while it is unchanged."
         }
        },
        "required": [
         "start_with",
         "likely_noise",
         "summary",
         "health",
         "model",
         "generated_at",
         "input_hash"
        ]
       }
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/analysis/compare": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "anyOf": [
       {
        "type": "object",
        "properties": {
         "comparison": {
          "type": "null"
         },
         "is_first_run": {
          "type": "boolean"
         },
         "current": {
          "$ref": "#/components/schemas/RunCounts"
         }
        },
        "required": [
         "comparison",
         "is_first_run",
         "current"
        ]
       },
       {
        "type": "object",
        "properties": {
         "comparison": {
          "$ref": "#/components/schemas/ComparisonResult"
         },
         "is_first_run": {
          "type": "boolean"
         },
         "current": {
          "$ref": "#/components/schemas/RunCounts"
         },
         "baseline": {
          "$ref": "#/components/schemas/RunCounts"
         },
         "same_version": {
          "type": [
           "boolean",
           "null"
          ]
         },
         "changes": {
          "type": [
           "array",
           "null"
          ],
          "items": {
           "$ref": "#/components/schemas/ChangeSince"
          }
         }
        },
        "required": [
         "comparison",
         "is_first_run",
         "current",
         "baseline",
         "same_version",
         "changes"
        ]
       }
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/analysis/history": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "anyOf": [
        {
         "$ref": "#/components/schemas/SuccessfulRun"
        },
        {
         "$ref": "#/components/schemas/FailedRun"
        }
       ]
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/analysis/queue": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "running": {
        "type": [
         "object",
         "null"
        ],
        "properties": {
         "projectId": {
          "type": "string"
         },
         "name": {
          "type": "string"
         },
         "trigger": {
          "type": "string",
          "enum": [
           "manual",
           "schedule",
           "push",
           "current"
          ]
         }
        },
        "required": [
         "projectId",
         "name",
         "trigger"
        ]
       },
       "queued": {
        "type": "number"
       },
       "waiting": {
        "type": "array",
        "items": {
         "type": "object",
         "properties": {
          "projectId": {
           "type": "string"
          },
          "name": {
           "type": "string"
          }
         },
         "required": [
          "projectId",
          "name"
         ]
        }
       }
      },
      "required": [
       "running",
       "queued",
       "waiting"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  }
 },
 "GET /api/v1/analysis/status": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/ProjectAnalysisStatus"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/analytics/summary": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/AnalyticsSummary"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/analytics/top-categories": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/CategoryStat"
      }
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/api-keys": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/OwnedApiKey"
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  },
  "403": {}
 },
 "GET /api/v1/ask": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "answers": {
        "type": "boolean",
        "description": "Whether a question is answered."
       },
       "why": {
        "type": [
         "string",
         "null"
        ],
        "description": "Why none is."
       },
       "not": {
        "type": [
         "string",
         "null"
        ],
        "enum": [
         "NO_MODEL",
         "ASSISTANT_OFF",
         null
        ],
        "description": "The same for a program: whether there is a model to choose, or the assistant to turn on."
       },
       "model": {
        "type": [
         "object",
         "null"
        ],
        "properties": {
         "provider": {
          "type": "string"
         },
         "name": {
          "type": "string"
         }
        },
        "required": [
         "provider",
         "name"
        ],
        "description": "Who reads what is asked, and what is looked up for it."
       }
      },
      "required": [
       "answers",
       "why",
       "not",
       "model"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  }
 },
 "GET /api/v1/ask/conversations": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/ConversationInShort"
      }
     },
     "total": {
      "type": "number"
     },
     "limit": {
      "type": "number"
     },
     "offset": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total",
     "limit",
     "offset"
    ]
   }
  }
 },
 "GET /api/v1/ask/conversations/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "answering": {
        "type": "boolean"
       },
       "id": {
        "type": "string"
       },
       "title": {
        "type": "string",
        "description": "Its first question, in short."
       },
       "project": {
        "anyOf": [
         {
          "$ref": "#/components/schemas/About"
         },
         {
          "type": "null"
         }
        ],
        "description": "The project it is about; null when it is about the workspace."
       },
       "createdAt": {
        "type": "string"
       },
       "updatedAt": {
        "type": "string"
       },
       "messages": {
        "type": "array",
        "items": {
         "anyOf": [
          {
           "$ref": "#/components/schemas/QuestionMessage"
          },
          {
           "$ref": "#/components/schemas/AnswerMessage"
          }
         ]
        }
       }
      },
      "required": [
       "answering",
       "id",
       "title",
       "project",
       "createdAt",
       "updatedAt",
       "messages"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "404": {
   "codes": [
    "UNKNOWN_CONVERSATION"
   ]
  }
 },
 "GET /api/v1/audit": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/AuditEvent"
      }
     },
     "total": {
      "type": "number"
     },
     "limit": {
      "type": "number"
     },
     "offset": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total",
     "limit",
     "offset"
    ]
   }
  }
 },
 "GET /api/v1/auth/me": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "anyOf": [
       {
        "type": "object",
        "properties": {
         "id": {
          "type": "string"
         },
         "role": {
          "type": "string",
          "enum": [
           "admin",
           "analyst",
           "viewer"
          ]
         },
         "authMethod": {
          "type": "string",
          "enum": [
           "agent",
           "jwt",
           "api-key"
          ]
         },
         "displayName": {
          "type": "string"
         },
         "username": {
          "type": "string"
         },
         "email": {
          "type": "string"
         }
        },
        "required": [
         "id",
         "role",
         "authMethod",
         "displayName",
         "username",
         "email"
        ]
       },
       {
        "type": "object",
        "properties": {
         "id": {
          "type": "string"
         },
         "role": {
          "type": "string",
          "enum": [
           "admin",
           "analyst",
           "viewer"
          ]
         },
         "authMethod": {
          "type": "string",
          "enum": [
           "agent",
           "jwt",
           "api-key"
          ]
         },
         "displayName": {
          "type": "string"
         },
         "username": {
          "type": "string"
         }
        },
        "required": [
         "id",
         "role",
         "authMethod",
         "displayName",
         "username"
        ]
       }
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  }
 },
 "GET /api/v1/auth/sessions": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/OpenSession"
      }
     }
    },
    "required": [
     "data"
    ]
   }
  }
 },
 "GET /api/v1/backups": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/Backup"
      }
     },
     "total": {
      "type": "number"
     },
     "directory": {
      "type": "string"
     },
     "keep": {
      "type": "number"
     },
     "every_hours": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total",
     "directory",
     "keep",
     "every_hours"
    ]
   }
  }
 },
 "GET /api/v1/config": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "version": {
        "type": "string"
       },
       "graph": {
        "type": "object",
        "properties": {
         "provider": {
          "type": "string"
         }
        },
        "required": [
         "provider"
        ]
       },
       "store": {
        "type": "object",
        "properties": {
         "backend": {
          "type": "string",
          "enum": [
           "sqlite",
           "postgres"
          ]
         }
        },
        "required": [
         "backend"
        ]
       },
       "analyzers": {
        "type": "array",
        "items": {
         "type": "object",
         "properties": {
          "id": {
           "type": "string"
          },
          "name": {
           "type": "string"
          },
          "enabled": {
           "type": "boolean"
          },
          "rules": {
           "type": "number"
          },
          "rules_disabled": {
           "type": "number"
          }
         },
         "required": [
          "id",
          "name",
          "enabled",
          "rules",
          "rules_disabled"
         ]
        }
       },
       "reasoning": {
        "type": "object",
        "properties": {
         "configured": {
          "type": "boolean"
         },
         "provider": {
          "type": [
           "string",
           "null"
          ]
         },
         "enabled_by_default": {
          "type": "boolean"
         }
        },
        "required": [
         "configured",
         "provider",
         "enabled_by_default"
        ]
       },
       "assistant": {
        "type": "object",
        "properties": {
         "enabled": {
          "type": "boolean"
         }
        },
        "required": [
         "enabled"
        ]
       },
       "vulnerabilities": {
        "type": "object",
        "properties": {
         "source": {
          "type": "string"
         },
         "lookup_by_default": {
          "type": "boolean"
         }
        },
        "required": [
         "source",
         "lookup_by_default"
        ]
       },
       "code": {
        "type": "object",
        "properties": {
         "kept": {
          "type": "boolean"
         }
        },
        "required": [
         "kept"
        ]
       },
       "current": {
        "type": "object",
        "properties": {
         "kept": {
          "type": "boolean"
         },
         "looks_every_minutes": {
          "type": "number"
         }
        },
        "required": [
         "kept",
         "looks_every_minutes"
        ]
       },
       "security": {
        "type": "object",
        "properties": {
         "session_max_age_minutes": {
          "type": "number"
         },
         "rate_limit": {
          "type": [
           "object",
           "null"
          ],
          "properties": {
           "max": {
            "type": "number"
           },
           "account_max": {
            "type": "number"
           },
           "window_seconds": {
            "type": "number"
           }
          },
          "required": [
           "max",
           "account_max",
           "window_seconds"
          ]
         },
         "sso_providers": {
          "type": "number"
         },
         "setup_token_required": {
          "type": "boolean"
         }
        },
        "required": [
         "session_max_age_minutes",
         "rate_limit",
         "sso_providers",
         "setup_token_required"
        ]
       },
       "updated_at": {
        "type": [
         "string",
         "null"
        ]
       }
      },
      "required": [
       "version",
       "graph",
       "store",
       "analyzers",
       "reasoning",
       "assistant",
       "vulnerabilities",
       "code",
       "current",
       "security",
       "updated_at"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  }
 },
 "GET /api/v1/connections": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "systems": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/SystemOffered"
        }
       },
       "accounts": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/AccountListed"
        }
       },
       "projects": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/ProjectConnected"
        }
       }
      },
      "required": [
       "systems",
       "accounts",
       "projects"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  }
 },
 "GET /api/v1/connections/places": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/Place"
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  },
  "400": {
   "codes": [
    "NOT_CONNECTABLE"
   ]
  },
  "409": {
   "codes": [
    "NO_ACCOUNT",
    "TOKEN_UNREADABLE"
   ]
  },
  "422": {
   "codes": [
    "CONNECTION_REFUSED",
    "CONNECTION_UNREACHABLE"
   ]
  }
 },
 "GET /api/v1/findings": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/Finding"
      }
     },
     "total": {
      "type": "number"
     },
     "offset": {
      "type": "number"
     },
     "limit": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total",
     "offset",
     "limit"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/findings/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "locations": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/PlaceWithCode"
        }
       },
       "code_note": {
        "type": [
         "string",
         "null"
        ]
       },
       "id": {
        "type": "string",
        "description": "Globally unique identifier (UUID v4)."
       },
       "analyzer_id": {
        "type": "string",
        "description": "Identifier of the analyzer that produced this finding."
       },
       "title": {
        "type": "string",
        "description": "Human-readable title."
       },
       "description": {
        "type": "string",
        "description": "Detailed description of the finding."
       },
       "severity": {
        "type": "string",
        "enum": [
         "critical",
         "high",
         "medium",
         "low",
         "info"
        ],
        "description": "Severity / priority."
       },
       "category": {
        "type": "string",
        "enum": [
         "architecture",
         "performance",
         "security",
         "cost",
         "ai_quality",
         "reliability",
         "ux",
         "accessibility",
         "privacy",
         "compliance",
         "developer_experience",
         "product",
         "data",
         "documentation",
         "infrastructure"
        ],
        "description": "High-level category."
       },
       "evidence": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/Evidence"
        },
        "description": "Supporting evidence."
       },
       "confidence": {
        "type": "number",
        "description": "Analyzer's confidence in this finding (0–1)."
       },
       "tags": {
        "type": "array",
        "items": {
         "type": "string"
        },
        "description": "Tags for filtering and grouping."
       },
       "created_at": {
        "type": "string",
        "description": "ISO-8601 creation timestamp."
       },
       "suggested_fix": {
        "type": "string",
        "description": "Optional suggestion for how to fix the issue."
       },
       "estimated_impact": {
        "$ref": "#/components/schemas/EstimatedImpact",
        "description": "Partial impact estimate (may be incomplete at finding stage)."
       },
       "metadata": {
        "type": "object",
        "additionalProperties": {},
        "description": "Arbitrary structured metadata from the analyzer."
       }
      },
      "required": [
       "locations",
       "code_note",
       "id",
       "analyzer_id",
       "title",
       "description",
       "severity",
       "category",
       "evidence",
       "confidence",
       "tags",
       "created_at"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/findings/summary": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/FindingsCounted"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/findings/suppressed": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/SuppressionsSaid"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/gate": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "summary": {
        "type": "string",
        "description": "The verdict and the rules in force, each in the one sentence every surface says."
       },
       "rules_summary": {
        "type": "string"
       },
       "analyzed_at": {
        "type": "string"
       },
       "verdict": {
        "type": "string",
        "enum": [
         "pass",
         "fail"
        ]
       },
       "failing": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/GateHit"
        },
        "description": "Open opportunities that fail it, in rank order."
       },
       "held": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/GateHit"
        },
        "description": "Open opportunities that would fail it had the code added them, and do not: all they have was there when they were first found. Held where they are: each fails the gate once the code adds to it. In rank order."
       },
       "warnings": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/GateHit"
        },
        "description": "Open opportunities that warn, in rank order."
       },
       "reasons": {
        "type": "array",
        "items": {
         "type": "string"
        },
        "description": "Why it does not pass, one sentence per reason; empty when it passes."
       },
       "notes": {
        "type": "array",
        "items": {
         "type": "string"
        },
        "description": "What the rules name that the analysis does not know (a rule that does not exist): said, and gating nothing."
       },
       "open": {
        "type": "number",
        "description": "How many open opportunities were judged."
       },
       "in_force": {
        "$ref": "#/components/schemas/GateRulesInForce",
        "description": "The rules that judged them, and where they come from."
       }
      },
      "required": [
       "summary",
       "rules_summary",
       "analyzed_at",
       "verdict",
       "failing",
       "held",
       "warnings",
       "reasons",
       "notes",
       "open",
       "in_force"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/git-credentials": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/GitCredentialInfo"
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  }
 },
 "GET /api/v1/graph/entities": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/ListedEntity"
      }
     },
     "total": {
      "type": "number"
     },
     "limit": {
      "type": "number"
     },
     "offset": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total",
     "limit",
     "offset"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/graph/entities/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "entity": {
        "$ref": "#/components/schemas/Entity"
       },
       "connections": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/ConnectionGroup"
        }
       }
      },
      "required": [
       "entity",
       "connections"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "SEVERAL_ENTITIES",
    "UNKNOWN_ENTITY",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/graph/entities/:id/connections": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/ConnectionGroup"
      }
     },
     "limit": {
      "type": "number"
     },
     "offset": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "limit",
     "offset"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "SEVERAL_ENTITIES",
    "UNKNOWN_ENTITY",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/graph/entities/:id/dependence": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/Dependence"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "SEVERAL_ENTITIES",
    "UNKNOWN_ENTITY",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/graph/entities/:id/neighbors": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "note": {
        "type": "string"
       },
       "center": {
        "$ref": "#/components/schemas/Entity"
       },
       "entities": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/Entity"
        }
       },
       "relationships": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/Relationship"
        }
       },
       "hops": {
        "type": "object",
        "additionalProperties": {
         "type": "number"
        }
       },
       "depth": {
        "type": "number"
       },
       "entity_count": {
        "type": "number"
       },
       "relationship_count": {
        "type": "number"
       },
       "limit": {
        "type": "number"
       },
       "truncated": {
        "type": "boolean"
       }
      },
      "required": [
       "center",
       "entities",
       "relationships",
       "hops",
       "depth",
       "entity_count",
       "relationship_count",
       "limit",
       "truncated"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "SEVERAL_ENTITIES",
    "UNKNOWN_ENTITY",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/graph/export/:format": {
  "200": {
   "media": [
    "application/json",
    "application/xml"
   ]
  },
  "400": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "error": {
      "type": "string"
     },
     "message": {
      "type": "string"
     },
     "supported_formats": {
      "type": "array",
      "items": {
       "type": "string",
       "enum": [
        "json",
        "graphml"
       ]
      }
     }
    },
    "required": [
     "error",
     "message",
     "supported_formats"
    ]
   },
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/graph/map": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "allOf": [
       {
        "$ref": "#/components/schemas/SystemMap"
       },
       {
        "type": "object",
        "properties": {
         "parts": {
          "type": "array",
          "items": {
           "$ref": "#/components/schemas/MappedPart"
          }
         }
        },
        "required": [
         "parts"
        ]
       }
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/graph/search": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/Entity"
      }
     },
     "total": {
      "type": "number"
     },
     "limit": {
      "type": "number"
     },
     "query": {
      "type": "string"
     }
    },
    "required": [
     "data",
     "total",
     "limit",
     "query"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/graph/stats": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "total_entities": {
        "type": "number"
       },
       "total_relationships": {
        "type": "number"
       },
       "entities_by_type": {
        "type": "object",
        "additionalProperties": {
         "type": "number"
        }
       },
       "relationships_by_type": {
        "type": "object",
        "additionalProperties": {
         "type": "number"
        }
       }
      },
      "required": [
       "total_entities",
       "total_relationships",
       "entities_by_type",
       "relationships_by_type"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/health": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "$ref": "#/components/schemas/Liveness"
   }
  },
  "503": {
   "media": [
    "application/json"
   ],
   "schema": {
    "$ref": "#/components/schemas/NotAlive"
   }
  }
 },
 "GET /api/v1/health-score": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "overall": {
        "type": "number"
       },
       "score": {
        "type": "number"
       },
       "overall_health": {
        "type": "number"
       },
       "dimensions": {
        "type": "object",
        "additionalProperties": {
         "type": [
          "number",
          "null"
         ]
        }
       },
       "dimension_details": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/MaturityScore"
        }
       },
       "coverage": {
        "$ref": "#/components/schemas/CoverageReport",
        "description": "What the analysis checked: the index and the scores are computed from the rules that ran."
       },
       "previous_score": {
        "type": [
         "number",
         "null"
        ]
       },
       "formula": {
        "type": "string",
        "description": "What the number is and how it is computed (the engine's one formula)."
       },
       "size": {
        "type": "number",
        "description": "The size the points were divided over: product lines ÷ 20,000, at least 1 (1 when not recorded)."
       },
       "change": {
        "type": [
         "number",
         "null"
        ]
       },
       "finding_count": {
        "type": "number"
       },
       "opportunity_count": {
        "type": "number",
        "description": "Open opportunities (closed ones stay in the cache for history)."
       },
       "analyzed_at": {
        "type": "string"
       }
      },
      "required": [
       "overall",
       "score",
       "overall_health",
       "dimensions",
       "dimension_details",
       "coverage",
       "previous_score",
       "formula",
       "size",
       "change",
       "finding_count",
       "opportunity_count",
       "analyzed_at"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/health-score/history": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "type": "object",
       "properties": {
        "timestamp": {
         "type": "string"
        },
        "score": {
         "type": "number"
        },
        "grade": {
         "type": "string"
        },
        "complete": {
         "type": [
          "boolean",
          "null"
         ]
        },
        "same_scale": {
         "type": "boolean"
        }
       },
       "required": [
        "timestamp",
        "score",
        "grade",
        "complete",
        "same_scale"
       ]
      }
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/health/detailed": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "status": {
      "type": "string"
     },
     "timestamp": {
      "type": "string"
     },
     "uptime": {
      "type": "number"
     },
     "version": {
      "type": "string"
     },
     "commit": {
      "type": [
       "string",
       "null"
      ]
     },
     "store": {
      "type": "string",
      "enum": [
       "sqlite",
       "postgres"
      ]
     },
     "system": {
      "type": "object",
      "properties": {
       "platform": {
        "type": "string",
        "enum": [
         "aix",
         "android",
         "darwin",
         "freebsd",
         "haiku",
         "linux",
         "openbsd",
         "sunos",
         "win32",
         "cygwin",
         "netbsd"
        ]
       },
       "arch": {
        "type": "string"
       },
       "node_version": {
        "type": "string"
       },
       "cpus": {
        "type": "number"
       },
       "load_average": {
        "type": "array",
        "items": {
         "type": "number"
        }
       },
       "total_memory": {
        "type": "number"
       },
       "free_memory": {
        "type": "number"
       },
       "memory_usage_percent": {
        "type": "number"
       }
      },
      "required": [
       "platform",
       "arch",
       "node_version",
       "cpus",
       "load_average",
       "total_memory",
       "free_memory",
       "memory_usage_percent"
      ]
     },
     "process": {
      "type": "object",
      "properties": {
       "pid": {
        "type": "number"
       },
       "rss": {
        "type": "number"
       },
       "heap_total": {
        "type": "number"
       },
       "heap_used": {
        "type": "number"
       },
       "external": {
        "type": "number"
       }
      },
      "required": [
       "pid",
       "rss",
       "heap_total",
       "heap_used",
       "external"
      ]
     }
    },
    "required": [
     "status",
     "timestamp",
     "uptime",
     "version",
     "commit",
     "store",
     "system",
     "process"
    ]
   }
  }
 },
 "GET /api/v1/inbox": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "analyzed_at": {
        "type": "string"
       },
       "gate": {
        "type": "object",
        "properties": {
         "verdict": {
          "type": "string",
          "enum": [
           "pass",
           "fail"
          ]
         },
         "summary": {
          "type": "string"
         },
         "not_judged": {
          "type": "array",
          "items": {
           "type": "string"
          }
         }
        },
        "required": [
         "verdict",
         "summary",
         "not_judged"
        ],
        "description": "Whether the project passes its gate as it stands, that in the sentence every surface says, and why it fails beyond the opportunities listed: what the analysis could not judge, which deciding or fixing one does not clear."
       },
       "sections": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/InboxSection"
        },
        "description": "The sections that hold something, in order."
       },
       "next": {
        "anyOf": [
         {
          "$ref": "#/components/schemas/InboxItem"
         },
         {
          "type": "null"
         }
        ],
        "description": "The one thing to do next: the first item that asks something. Null when nothing does."
       },
       "open": {
        "type": "number",
        "description": "How many opportunities ask something."
       }
      },
      "required": [
       "analyzed_at",
       "gate",
       "sections",
       "next",
       "open"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/invites": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "type": "object",
       "properties": {
        "id": {
         "type": "string"
        },
        "email": {
         "type": "string"
        },
        "role": {
         "type": "string",
         "enum": [
          "admin",
          "analyst",
          "viewer"
         ]
        },
        "invitedBy": {
         "type": [
          "string",
          "null"
         ]
        },
        "status": {
         "type": "string",
         "enum": [
          "expired",
          "pending"
         ]
        },
        "createdAt": {
         "type": "string"
        },
        "expiresAt": {
         "type": "string"
        }
       },
       "required": [
        "id",
        "email",
        "role",
        "invitedBy",
        "status",
        "createdAt",
        "expiresAt"
       ]
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  }
 },
 "GET /api/v1/metrics/performance": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "type": "object",
       "properties": {
        "label": {
         "type": "string"
        },
        "value": {
         "type": "string"
        },
        "unit": {
         "type": "string"
        }
       },
       "required": [
        "label",
        "value",
        "unit"
       ]
      }
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/model": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "in_use": {
        "type": [
         "object",
         "null"
        ],
        "properties": {
         "provider": {
          "type": "object",
          "properties": {
           "id": {
            "type": "string"
           },
           "name": {
            "type": "string"
           }
          },
          "required": [
           "id",
           "name"
          ]
         },
         "name": {
          "type": "string"
         },
         "base_url": {
          "type": [
           "string",
           "null"
          ]
         },
         "has_key": {
          "type": "boolean"
         },
         "from": {
          "type": "string",
          "enum": [
           "environment",
           "saved"
          ]
         },
         "saved_by": {
          "type": [
           "string",
           "null"
          ]
         },
         "saved_at": {
          "type": [
           "string",
           "null"
          ]
         }
        },
        "required": [
         "provider",
         "name",
         "base_url",
         "has_key",
         "from",
         "saved_by",
         "saved_at"
        ]
       },
       "providers": {
        "type": "array",
        "items": {
         "type": "object",
         "properties": {
          "id": {
           "type": "string"
          },
          "name": {
           "type": "string"
          },
          "needs_key": {
           "type": "boolean"
          },
          "needs_address": {
           "type": "boolean"
          },
          "keys_at": {
           "type": [
            "string",
            "null"
           ]
          }
         },
         "required": [
          "id",
          "name",
          "needs_key",
          "needs_address",
          "keys_at"
         ]
        }
       }
      },
      "required": [
       "in_use",
       "providers"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  }
 },
 "GET /api/v1/openapi.json": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "additionalProperties": {}
   }
  }
 },
 "GET /api/v1/opportunities": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/RankedOpportunity"
      }
     },
     "total": {
      "type": "number"
     },
     "limit": {
      "type": "number"
     },
     "offset": {
      "type": "number"
     },
     "has_more": {
      "type": "boolean"
     }
    },
    "required": [
     "data",
     "total",
     "limit",
     "offset",
     "has_more"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/opportunities/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "allOf": [
       {
        "$ref": "#/components/schemas/Opportunity"
       },
       {
        "$ref": "#/components/schemas/OpportunityPage"
       }
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/outcomes": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "anyOf": [
       {
        "type": "array",
        "items": {
         "type": "object"
        }
       },
       {
        "type": "array",
        "items": {
         "type": "object",
         "properties": {
          "counts": {
           "type": "string"
          },
          "opportunityId": {
           "type": "string"
          },
          "ruleId": {
           "type": "string"
          },
          "kind": {
           "type": "string",
           "enum": [
            "validated",
            "suppressed",
            "progress",
            "grown",
            "recounted",
            "regressed",
            "resolved_untracked",
            "new"
           ]
          },
          "before": {
           "type": "number"
          },
          "after": {
           "type": "number"
          },
          "suppressed": {
           "type": "number",
           "description": "Of the locations that left the count, how many left by a suppression written in the repository, not by a fix. Absent when none did."
          },
          "cause": {
           "type": "string",
           "enum": [
            "suppressed",
            "rule_changed",
            "engine_changed",
            "not_judged",
            "code_unchanged"
           ],
           "description": "Of a count that shows no change to the code: why it moved."
          },
          "since": {
           "type": "string",
           "description": "Of a verified fix: when the opportunity was first reported."
          },
          "at": {
           "type": "string"
          }
         },
         "required": [
          "counts",
          "opportunityId",
          "ruleId",
          "kind",
          "before",
          "after",
          "at"
         ]
        }
       }
      ]
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/production": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "project": {
        "type": "object",
        "properties": {
         "id": {
          "type": "string"
         },
         "name": {
          "type": "string"
         }
        },
        "required": [
         "id",
         "name"
        ]
       },
       "source": {
        "anyOf": [
         {
          "$ref": "#/components/schemas/ProductionSourceInfo"
         },
         {
          "type": "null"
         }
        ]
       },
       "signals": {
        "anyOf": [
         {
          "$ref": "#/components/schemas/ProductionSignals"
         },
         {
          "type": "null"
         }
        ]
       }
      },
      "required": [
       "project",
       "source",
       "signals"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_PROJECT",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/projects": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/ShownProject"
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  }
 },
 "GET /api/v1/projects/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/ShownProject"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "404": {}
 },
 "GET /api/v1/projects/compare/health": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "type": "object",
       "properties": {
        "id": {
         "type": "string"
        },
        "name": {
         "type": "string"
        },
        "slug": {
         "type": "string"
        },
        "healthScore": {
         "type": [
          "number",
          "null"
         ]
        },
        "language": {
         "type": [
          "string",
          "null"
         ]
        },
        "frameworks": {
         "type": "array",
         "items": {
          "type": "string"
         }
        },
        "lastAnalysis": {
         "type": [
          "string",
          "null"
         ]
        }
       },
       "required": [
        "id",
        "name",
        "slug",
        "healthScore",
        "language",
        "frameworks",
        "lastAnalysis"
       ]
      }
     },
     "total": {
      "type": "number"
     },
     "avgHealth": {
      "type": [
       "number",
       "null"
      ],
      "description": "Average over analyzed projects only; null when none has been analyzed."
     }
    },
    "required": [
     "data",
     "total",
     "avgHealth"
    ]
   }
  }
 },
 "GET /api/v1/push-hook": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/PushHookView"
     }
    },
    "required": [
     "data"
    ]
   }
  }
 },
 "GET /api/v1/push-hook/deliveries": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/PushDelivery"
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  }
 },
 "GET /api/v1/reports/:format": {
  "200": {
   "media": [
    "application/json",
    "application/sarif+json",
    "text/html",
    "text/markdown"
   ]
  },
  "400": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "error": {
      "type": "string"
     },
     "message": {
      "type": "string"
     },
     "supported_formats": {
      "type": "array",
      "items": {
       "type": "string",
       "enum": [
        "json",
        "markdown",
        "html",
        "sarif"
       ]
      }
     }
    },
    "required": [
     "error",
     "message",
     "supported_formats"
    ]
   },
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/rules": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "type": "object",
       "properties": {
        "id": {
         "type": "string"
        },
        "analyzer": {
         "type": "string"
        },
        "analyzer_name": {
         "type": "string"
        },
        "title": {
         "type": "string"
        },
        "known_as": {
         "type": "array",
         "items": {
          "$ref": "#/components/schemas/KnownName"
         }
        },
        "category": {
         "type": "string",
         "enum": [
          "architecture",
          "performance",
          "security",
          "cost",
          "ai_quality",
          "reliability",
          "ux",
          "accessibility",
          "privacy",
          "compliance",
          "developer_experience",
          "product",
          "data",
          "documentation",
          "infrastructure"
         ]
        },
        "severity": {
         "type": "string",
         "enum": [
          "critical",
          "high",
          "medium",
          "low",
          "info"
         ]
        },
        "precision": {
         "type": "number"
        },
        "stated_precision": {
         "type": "number"
        },
        "judged": {
         "anyOf": [
          {
           "$ref": "#/components/schemas/Judged"
          },
          {
           "type": "null"
          }
         ]
        },
        "basis": {
         "type": "string"
        },
        "rationale": {
         "type": "string"
        },
        "fix": {
         "type": "string"
        },
        "check_yourself": {
         "type": [
          "string",
          "null"
         ]
        },
        "effort": {
         "type": "object",
         "properties": {
          "baseHours": {
           "type": "number"
          },
          "perOccurrenceHours": {
           "type": "number"
          }
         },
         "required": [
          "baseHours",
          "perOccurrenceHours"
         ]
        },
        "quantifiable_with": {
         "type": "array",
         "items": {
          "type": "string"
         }
        },
        "languages": {
         "type": [
          "array",
          "null"
         ],
         "items": {
          "type": "string"
         }
        },
        "when_asked": {
         "type": "boolean"
        },
        "enabled": {
         "type": "boolean"
        },
        "found": {
         "type": "array",
         "items": {
          "$ref": "#/components/schemas/FoundInProject"
         }
        }
       },
       "required": [
        "id",
        "analyzer",
        "analyzer_name",
        "title",
        "known_as",
        "category",
        "severity",
        "precision",
        "stated_precision",
        "judged",
        "basis",
        "rationale",
        "fix",
        "check_yourself",
        "effort",
        "quantifiable_with",
        "languages",
        "when_asked",
        "enabled",
        "found"
       ]
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  }
 },
 "GET /api/v1/rules/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/RuleInFull"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "404": {}
 },
 "GET /api/v1/schedules": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/ScheduledReport"
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  }
 },
 "GET /api/v1/schedules/history": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/ReportRun"
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  }
 },
 "GET /api/v1/schedules/runs/:runId/:format": {
  "200": {
   "media": [
    "application/json",
    "application/sarif+json",
    "text/html",
    "text/markdown"
   ]
  },
  "404": {}
 },
 "GET /api/v1/search": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/SearchResult"
      }
     },
     "total": {
      "type": "number"
     },
     "query": {
      "type": "string"
     }
    },
    "required": [
     "data",
     "total",
     "query"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/setup/status": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "setupRequired": {
        "type": "boolean"
       },
       "hasUsers": {
        "type": "boolean"
       },
       "tokenRequired": {
        "type": "boolean"
       }
      },
      "required": [
       "setupRequired",
       "hasUsers",
       "tokenRequired"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  }
 },
 "GET /api/v1/sso/login/:provider": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "redirectUrl": {
      "type": "string"
     },
     "provider": {
      "type": "string"
     },
     "entityId": {
      "type": "string"
     },
     "acsUrl": {
      "type": "string"
     }
    },
    "required": [
     "redirectUrl",
     "provider",
     "entityId",
     "acsUrl"
    ]
   }
  },
  "404": {},
  "503": {}
 },
 "GET /api/v1/sso/metadata/:provider": {
  "200": {
   "media": [
    "application/samlmetadata+xml"
   ]
  },
  "404": {},
  "503": {}
 },
 "GET /api/v1/sso/providers": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "type": "object",
       "properties": {
        "id": {
         "type": "string"
        },
        "provider": {
         "type": "string"
        },
        "displayName": {
         "type": "string"
        },
        "entityId": {
         "type": "string"
        },
        "ssoUrl": {
         "type": "string"
        },
        "autoProvision": {
         "type": "boolean"
        },
        "defaultRole": {
         "type": "string",
         "enum": [
          "admin",
          "analyst",
          "viewer"
         ]
        },
        "groupRoleMapping": {
         "type": "object",
         "additionalProperties": {
          "type": "string",
          "enum": [
           "admin",
           "analyst",
           "viewer"
          ]
         }
        },
        "createdAt": {
         "type": "string"
        },
        "serviceProvider": {
         "type": [
          "object",
          "null"
         ],
         "properties": {
          "acsUrl": {
           "type": "string"
          },
          "entityId": {
           "type": "string"
          },
          "metadataUrl": {
           "type": "string"
          }
         },
         "required": [
          "acsUrl",
          "entityId",
          "metadataUrl"
         ]
        }
       },
       "required": [
        "id",
        "provider",
        "displayName",
        "entityId",
        "ssoUrl",
        "autoProvision",
        "defaultRole",
        "groupRoleMapping",
        "createdAt",
        "serviceProvider"
       ]
      }
     },
     "total": {
      "type": "number"
     },
     "problem": {
      "type": [
       "string",
       "null"
      ]
     }
    },
    "required": [
     "data",
     "total",
     "problem"
    ]
   }
  }
 },
 "GET /api/v1/sso/providers/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/SSOProvider"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "404": {}
 },
 "GET /api/v1/sso/public": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "anyOf": [
       {
        "type": "array",
        "items": {
         "type": "object"
        }
       },
       {
        "type": "array",
        "items": {
         "type": "object",
         "properties": {
          "id": {
           "type": "string"
          },
          "displayName": {
           "type": "string"
          }
         },
         "required": [
          "id",
          "displayName"
         ]
        }
       }
      ]
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  }
 },
 "GET /api/v1/sso/service-provider/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": [
       "object",
       "null"
      ],
      "properties": {
       "acsUrl": {
        "type": "string"
       },
       "entityId": {
        "type": "string"
       },
       "metadataUrl": {
        "type": "string"
       }
      },
      "required": [
       "acsUrl",
       "entityId",
       "metadataUrl"
      ]
     },
     "problem": {
      "type": [
       "string",
       "null"
      ]
     }
    },
    "required": [
     "data",
     "problem"
    ]
   }
  }
 },
 "GET /api/v1/timeline": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/Timeline"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/timeline/events": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/TimelineEvent"
      }
     },
     "total": {
      "type": "number"
     },
     "limit": {
      "type": "number"
     },
     "offset": {
      "type": "number"
     },
     "by_type": {
      "type": "object",
      "additionalProperties": {
       "type": "number"
      }
     }
    },
    "required": [
     "data",
     "total",
     "limit",
     "offset",
     "by_type"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/timeline/months": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/TimelineMonth"
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/timeline/snapshots": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/TimelineSnapshot"
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/timeline/trends": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/TrendSeries"
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "GET /api/v1/users": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "type": "object",
       "properties": {
        "lastSignInAt": {
         "type": [
          "string",
          "null"
         ]
        },
        "sessions": {
         "type": "number"
        },
        "apiKeys": {
         "type": "number"
        },
        "id": {
         "type": "string"
        },
        "username": {
         "type": "string"
        },
        "email": {
         "type": "string"
        },
        "role": {
         "type": "string",
         "enum": [
          "admin",
          "analyst",
          "viewer"
         ]
        },
        "displayName": {
         "type": "string"
        },
        "createdAt": {
         "type": "string"
        },
        "updatedAt": {
         "type": "string"
        },
        "authMethod": {
         "type": "string",
         "enum": [
          "local",
          "sso"
         ]
        },
        "ssoProvider": {
         "type": "string"
        },
        "status": {
         "type": "string",
         "enum": [
          "disabled",
          "active"
         ]
        }
       },
       "required": [
        "lastSignInAt",
        "sessions",
        "apiKeys",
        "id",
        "username",
        "email",
        "role",
        "displayName",
        "createdAt",
        "updatedAt",
        "authMethod",
        "status"
       ]
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  }
 },
 "GET /api/v1/users/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/PublicUser"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "404": {}
 },
 "GET /api/v1/users/:id/access": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "sessions": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/OpenSession"
        }
       },
       "apiKeys": {
        "type": "array",
        "items": {
         "type": "object",
         "properties": {
          "owner": {
           "type": "string"
          },
          "id": {
           "type": "string",
           "description": "Unique identifier for this key entry."
          },
          "name": {
           "type": "string",
           "description": "Human-readable name / description."
          },
          "userId": {
           "type": "string",
           "description": "The user who owns this key."
          },
          "role": {
           "type": "string",
           "enum": [
            "admin",
            "analyst",
            "viewer"
           ],
           "description": "Role granted when authenticating with this key."
          },
          "createdAt": {
           "type": "string",
           "description": "ISO-8601 timestamp of when the key was created."
          },
          "lastUsedAt": {
           "type": [
            "string",
            "null"
           ],
           "description": "ISO-8601 timestamp of the most recent successful validation."
          },
          "expiresAt": {
           "type": [
            "string",
            "null"
           ],
           "description": "Optional ISO-8601 expiry timestamp. `null` means no expiry."
          }
         },
         "required": [
          "owner",
          "id",
          "name",
          "userId",
          "role",
          "createdAt",
          "lastUsedAt",
          "expiresAt"
         ]
        }
       },
       "agents": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/ShownAgent"
        }
       }
      },
      "required": [
       "sessions",
       "apiKeys",
       "agents"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "404": {}
 },
 "GET /api/v1/webhooks": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/PublicWebhook"
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  }
 },
 "GET /api/v1/webhooks/:id/deliveries": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/DeliveryLogEntry"
      }
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "data",
     "total"
    ]
   }
  },
  "404": {}
 },
 "GET /api/v1/webhooks/events": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "type": "object",
       "properties": {
        "event": {
         "type": "string",
         "enum": [
          "analysis.complete",
          "analysis.failed",
          "opportunity.created",
          "outcome.grown",
          "outcome.regressed",
          "outcome.validated",
          "opportunity.updated",
          "report.generated"
         ]
        },
        "name": {
         "type": "string"
        },
        "description": {
         "type": "string"
        },
        "by_severity": {
         "type": "boolean"
        }
       },
       "required": [
        "event",
        "name",
        "description",
        "by_severity"
       ]
      }
     }
    },
    "required": [
     "data"
    ]
   }
  }
 },
 "GET /api/v1/webhooks/formats": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "array",
      "items": {
       "type": "object",
       "properties": {
        "format": {
         "type": "string",
         "enum": [
          "json",
          "slack",
          "teams",
          "google_chat",
          "discord"
         ]
        },
        "name": {
         "type": "string"
        },
        "address": {
         "type": [
          "string",
          "null"
         ]
        },
        "events": {
         "type": "array",
         "items": {
          "type": "string",
          "enum": [
           "analysis.complete",
           "analysis.failed",
           "opportunity.created",
           "outcome.grown",
           "outcome.regressed",
           "outcome.validated",
           "opportunity.updated",
           "report.generated"
          ]
         }
        },
        "min_severity": {
         "type": "string",
         "enum": [
          "critical",
          "high",
          "medium",
          "low",
          "info"
         ]
        },
        "sends": {
         "type": "string"
        }
       },
       "required": [
        "format",
        "name",
        "address",
        "events",
        "min_severity",
        "sends"
       ]
      }
     }
    },
    "required": [
     "data"
    ]
   }
  }
 },
 "GET /health": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "$ref": "#/components/schemas/Liveness"
   }
  },
  "503": {
   "media": [
    "application/json"
   ],
   "schema": {
    "$ref": "#/components/schemas/NotAlive"
   }
  }
 },
 "GET /install.ps1": {
  "200": {
   "media": [
    "text/plain"
   ]
  }
 },
 "GET /install.sh": {
  "200": {
   "media": [
    "text/plain"
   ]
  }
 },
 "GET /install/:file": {
  "200": {
   "media": [
    "application/gzip"
   ]
  },
  "404": {}
 },
 "GET /ws": {},
 "PATCH /api/v1/config": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/AnalysisSettings"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {}
 },
 "PATCH /api/v1/opportunities/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "allOf": [
       {
        "$ref": "#/components/schemas/Opportunity"
       },
       {
        "$ref": "#/components/schemas/OpportunityPage"
       }
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  },
  "409": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "error": {
      "type": "string"
     },
     "message": {
      "type": "string"
     },
     "allowed": {
      "type": "array",
      "items": {
       "type": "string",
       "enum": [
        "proposed",
        "accepted",
        "rejected",
        "in_progress",
        "implemented",
        "validated",
        "archived"
       ]
      }
     }
    },
    "required": [
     "error",
     "message",
     "allowed"
    ]
   }
  }
 },
 "PATCH /api/v1/webhooks/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/PublicWebhook"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "UNKNOWN_PROJECT"
   ]
  },
  "404": {}
 },
 "POST /api/v1/agents": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "goes_to": {
        "type": "string"
       }
      },
      "required": [
       "goes_to"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "AGENT_REFUSED"
   ]
  },
  "403": {}
 },
 "POST /api/v1/agents/asking": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "name": {
        "type": "string"
       },
       "site": {
        "type": [
         "string",
         "null"
        ]
       },
       "opens": {
        "type": "string",
        "enum": [
         "tools",
         "api"
        ]
       },
       "answered_at": {
        "type": "object",
        "properties": {
         "kind": {
          "anyOf": [
           {
            "type": "string",
            "enum": [
             "site"
            ]
           },
           {
            "type": "string",
            "enum": [
             "computer"
            ]
           }
          ]
         },
         "name": {
          "type": "string"
         }
        },
        "required": [
         "kind",
         "name"
        ],
        "description": "Where the answer goes: a program on the person's own computer, or a site."
       },
       "roles": {
        "type": "array",
        "items": {
         "type": "string",
         "enum": [
          "admin",
          "analyst",
          "viewer"
         ]
        },
        "description": "What it may be let do: no more than who is asked."
       }
      },
      "required": [
       "name",
       "site",
       "opens",
       "answered_at",
       "roles"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "AGENT_REFUSED"
   ]
  }
 },
 "POST /api/v1/analyze": {
  "202": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "message": {
      "type": "string"
     },
     "project": {
      "$ref": "#/components/schemas/About"
     },
     "status": {
      "$ref": "#/components/schemas/ProjectAnalysisStatus"
     },
     "endpoints": {
      "type": "object",
      "properties": {
       "status": {
        "type": "string"
       },
       "opportunities": {
        "type": "string"
       }
      },
      "required": [
       "status",
       "opportunities"
      ]
     }
    },
    "required": [
     "message",
     "project",
     "status",
     "endpoints"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_MISMATCH",
    "PROJECT_REQUIRED"
   ]
  },
  "403": {
   "codes": [
    "REASONING_OFF"
   ]
  },
  "404": {
   "codes": [
    "UNKNOWN_PROJECT"
   ]
  },
  "409": {
   "codes": [
    "ANALYSIS_RUNNING",
    "NOT_FOR_MODELS"
   ]
  },
  "422": {
   "codes": [
    "CLONE_FAILED",
    "REPOSITORY_TOO_LARGE"
   ]
  },
  "429": {
   "codes": [
    "QUEUE_FULL"
   ]
  },
  "503": {
   "codes": [
    "SERVER_STOPPING"
   ]
  }
 },
 "POST /api/v1/api-keys": {
  "201": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "id": {
        "type": "string"
       },
       "key": {
        "type": "string"
       },
       "info": {
        "$ref": "#/components/schemas/OwnedApiKey"
       }
      },
      "required": [
       "id",
       "key",
       "info"
      ]
     },
     "message": {
      "type": "string"
     }
    },
    "required": [
     "data",
     "message"
    ]
   }
  },
  "400": {},
  "403": {},
  "409": {}
 },
 "POST /api/v1/ask": {
  "200": {
   "media": [
    "text/event-stream"
   ]
  },
  "404": {
   "codes": [
    "UNKNOWN_CONVERSATION",
    "UNKNOWN_PROJECT"
   ]
  },
  "409": {
   "codes": [
    "ANSWERING",
    "ASSISTANT_OFF",
    "NO_MODEL"
   ]
  },
  "429": {
   "codes": [
    "ANSWERING"
   ]
  }
 },
 "POST /api/v1/ask/conversations/:id/cards/:card": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/Card"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "404": {
   "codes": [
    "UNKNOWN_CARD",
    "UNKNOWN_CONVERSATION"
   ]
  },
  "409": {
   "codes": [
    "CARD_SETTLED"
   ]
  }
 },
 "POST /api/v1/ask/conversations/:id/stop": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "stopped": {
        "type": "boolean"
       }
      },
      "required": [
       "stopped"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "404": {
   "codes": [
    "UNKNOWN_CONVERSATION"
   ]
  }
 },
 "POST /api/v1/auth/login": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "token": {
        "type": "string"
       },
       "user": {
        "$ref": "#/components/schemas/PublicUser"
       }
      },
      "required": [
       "token",
       "user"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {},
  "401": {},
  "429": {
   "codes": [
    "LOGIN_THROTTLED"
   ]
  }
 },
 "POST /api/v1/auth/logout": {
  "204": {}
 },
 "POST /api/v1/auth/refresh": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "token": {
        "type": "string"
       },
       "user": {
        "type": "object",
        "properties": {
         "id": {
          "type": "string"
         },
         "role": {
          "type": "string",
          "enum": [
           "admin",
           "analyst",
           "viewer"
          ]
         }
        },
        "required": [
         "id",
         "role"
        ]
       }
      },
      "required": [
       "token",
       "user"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "401": {}
 },
 "POST /api/v1/auth/sessions/revoke-others": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "revoked": {
        "type": "number"
       }
      },
      "required": [
       "revoked"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  }
 },
 "POST /api/v1/auth/ws-ticket": {
  "201": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "ticket": {
        "type": "string"
       },
       "expires_in": {
        "type": "number"
       }
      },
      "required": [
       "ticket",
       "expires_in"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "429": {
   "codes": [
    "TOO_MANY_TICKETS"
   ]
  }
 },
 "POST /api/v1/backups": {
  "201": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/BackupResult"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "409": {
   "codes": [
    "BACKUP_IN_PROGRESS"
   ]
  }
 },
 "POST /api/v1/hooks/github": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "anyOf": [
     {
      "type": "object",
      "properties": {
       "result": {
        "type": "string"
       },
       "message": {
        "type": "string"
       }
      },
      "required": [
       "result",
       "message"
      ]
     },
     {
      "type": "object",
      "properties": {
       "result": {
        "type": "string",
        "enum": [
         "rejected",
         "queued",
         "analyzed",
         "already_queued",
         "ignored",
         "failed"
        ]
       },
       "message": {
        "type": "string"
       },
       "projects": {
        "type": "array",
        "items": {
         "type": "object",
         "properties": {
          "id": {
           "type": "string"
          },
          "name": {
           "type": "string"
          }
         },
         "required": [
          "id",
          "name"
         ]
        }
       }
      },
      "required": [
       "result",
       "message",
       "projects"
      ]
     }
    ]
   }
  },
  "202": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "result": {
      "type": "string",
      "enum": [
       "rejected",
       "queued",
       "analyzed",
       "already_queued",
       "ignored",
       "failed"
      ]
     },
     "message": {
      "type": "string"
     },
     "projects": {
      "type": "array",
      "items": {
       "type": "object",
       "properties": {
        "id": {
         "type": "string"
        },
        "name": {
         "type": "string"
        }
       },
       "required": [
        "id",
        "name"
       ]
      }
     }
    },
    "required": [
     "result",
     "message",
     "projects"
    ]
   }
  },
  "400": {},
  "401": {},
  "404": {},
  "429": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "result": {
      "type": "string",
      "enum": [
       "rejected",
       "queued",
       "analyzed",
       "already_queued",
       "ignored",
       "failed"
      ]
     },
     "message": {
      "type": "string"
     },
     "projects": {
      "type": "array",
      "items": {
       "type": "object",
       "properties": {
        "id": {
         "type": "string"
        },
        "name": {
         "type": "string"
        }
       },
       "required": [
        "id",
        "name"
       ]
      }
     }
    },
    "required": [
     "result",
     "message",
     "projects"
    ]
   },
   "codes": [
    "QUEUE_FULL"
   ]
  }
 },
 "POST /api/v1/hooks/push": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "anyOf": [
     {
      "type": "object",
      "properties": {
       "result": {
        "type": "string"
       },
       "message": {
        "type": "string"
       }
      },
      "required": [
       "result",
       "message"
      ]
     },
     {
      "type": "object",
      "properties": {
       "result": {
        "type": "string",
        "enum": [
         "rejected",
         "queued",
         "analyzed",
         "already_queued",
         "ignored",
         "failed"
        ]
       },
       "message": {
        "type": "string"
       },
       "projects": {
        "type": "array",
        "items": {
         "type": "object",
         "properties": {
          "id": {
           "type": "string"
          },
          "name": {
           "type": "string"
          }
         },
         "required": [
          "id",
          "name"
         ]
        }
       }
      },
      "required": [
       "result",
       "message",
       "projects"
      ]
     }
    ]
   }
  },
  "202": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "result": {
      "type": "string",
      "enum": [
       "rejected",
       "queued",
       "analyzed",
       "already_queued",
       "ignored",
       "failed"
      ]
     },
     "message": {
      "type": "string"
     },
     "projects": {
      "type": "array",
      "items": {
       "type": "object",
       "properties": {
        "id": {
         "type": "string"
        },
        "name": {
         "type": "string"
        }
       },
       "required": [
        "id",
        "name"
       ]
      }
     }
    },
    "required": [
     "result",
     "message",
     "projects"
    ]
   }
  },
  "400": {},
  "401": {},
  "404": {},
  "429": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "result": {
      "type": "string",
      "enum": [
       "rejected",
       "queued",
       "analyzed",
       "already_queued",
       "ignored",
       "failed"
      ]
     },
     "message": {
      "type": "string"
     },
     "projects": {
      "type": "array",
      "items": {
       "type": "object",
       "properties": {
        "id": {
         "type": "string"
        },
        "name": {
         "type": "string"
        }
       },
       "required": [
        "id",
        "name"
       ]
      }
     }
    },
    "required": [
     "result",
     "message",
     "projects"
    ]
   },
   "codes": [
    "QUEUE_FULL"
   ]
  }
 },
 "POST /api/v1/invites": {
  "201": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "token": {
        "type": "string"
       },
       "url": {
        "type": [
         "string",
         "null"
        ]
       },
       "id": {
        "type": "string"
       },
       "email": {
        "type": "string"
       },
       "role": {
        "type": "string",
        "enum": [
         "admin",
         "analyst",
         "viewer"
        ]
       },
       "invitedBy": {
        "type": [
         "string",
         "null"
        ]
       },
       "status": {
        "type": "string",
        "enum": [
         "expired",
         "pending"
        ]
       },
       "createdAt": {
        "type": "string"
       },
       "expiresAt": {
        "type": "string"
       }
      },
      "required": [
       "token",
       "url",
       "id",
       "email",
       "role",
       "invitedBy",
       "status",
       "createdAt",
       "expiresAt"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {},
  "404": {
   "codes": [
    "LINK_UNKNOWN"
   ]
  },
  "409": {
   "codes": [
    "EMAIL_TAKEN"
   ]
  },
  "410": {
   "codes": [
    "LINK_EXPIRED"
   ]
  }
 },
 "POST /api/v1/links/open": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "kind": {
        "type": "string",
        "enum": [
         "join",
         "password",
         "sign-in"
        ]
       },
       "email": {
        "type": "string"
       },
       "role": {
        "type": "string",
        "enum": [
         "admin",
         "analyst",
         "viewer"
        ]
       },
       "username": {
        "anyOf": [
         {
          "type": "string"
         },
         {
          "type": "null"
         }
        ]
       },
       "expiresAt": {
        "type": "string"
       }
      },
      "required": [
       "kind",
       "email",
       "role",
       "username",
       "expiresAt"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {},
  "404": {
   "codes": [
    "LINK_UNKNOWN"
   ]
  },
  "409": {
   "codes": [
    "ACCOUNT_DISABLED",
    "SSO_ACCOUNT"
   ]
  },
  "410": {
   "codes": [
    "LINK_EXPIRED"
   ]
  }
 },
 "POST /api/v1/links/use": {
  "201": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "token": {
        "type": "string"
       },
       "user": {
        "$ref": "#/components/schemas/PublicUser"
       }
      },
      "required": [
       "token",
       "user"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {},
  "404": {
   "codes": [
    "LINK_UNKNOWN"
   ]
  },
  "409": {
   "codes": [
    "ACCOUNT_DISABLED",
    "EMAIL_TAKEN",
    "SSO_ACCOUNT",
    "USERNAME_TAKEN"
   ]
  },
  "410": {
   "codes": [
    "LINK_EXPIRED"
   ]
  }
 },
 "POST /api/v1/model/offers": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "models": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/ListedModel"
        }
       },
       "usual": {
        "type": [
         "string",
         "null"
        ]
       }
      },
      "required": [
       "models",
       "usual"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "422": {
   "codes": [
    "MODEL_ADDRESS",
    "MODEL_ANSWER",
    "MODEL_KEY"
   ]
  }
 },
 "POST /api/v1/opportunities/:id/fix": {
  "202": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/FixAsked"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_FINDING",
    "UNKNOWN_PROJECT"
   ]
  },
  "409": {
   "codes": [
    "NOT_FOR_MODELS",
    "NOT_WRITTEN",
    "NO_MODEL"
   ]
  },
  "429": {
   "codes": [
    "BUDGET_SPENT",
    "WRITING"
   ]
  }
 },
 "POST /api/v1/opportunities/:id/fix/pull-request": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/FixAsked"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "201": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/FixAsked"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_FIX",
    "UNKNOWN_PROJECT"
   ]
  },
  "409": {
   "codes": [
    "CLOSED",
    "NOT_CONNECTABLE",
    "NOT_PROVEN",
    "NO_ACCOUNT",
    "PUBLIC_REPOSITORY",
    "PULL_REQUESTS_OFF",
    "REDACTED",
    "TOKEN_UNREADABLE"
   ]
  },
  "422": {
   "codes": [
    "CONNECTION_REFUSED",
    "CONNECTION_UNREACHABLE"
   ]
  }
 },
 "POST /api/v1/opportunities/decisions": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "changed": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/RankedOpportunity"
        }
       },
       "refused": {
        "type": "array",
        "items": {
         "type": "object",
         "properties": {
          "id": {
           "type": "string"
          },
          "message": {
           "type": "string"
          }
         },
         "required": [
          "id",
          "message"
         ]
        }
       }
      },
      "required": [
       "changed",
       "refused"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "POST /api/v1/opportunities/decisions/undo": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "changed": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/RankedOpportunity"
        }
       },
       "refused": {
        "type": "array",
        "items": {
         "type": "object",
         "properties": {
          "id": {
           "type": "string"
          },
          "message": {
           "type": "string"
          }
         },
         "required": [
          "id",
          "message"
         ]
        }
       }
      },
      "required": [
       "changed",
       "refused"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_ANALYSIS",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "POST /api/v1/production/read": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/ProductionSignals"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_PRODUCTION_SOURCE",
    "NO_PROJECT",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "POST /api/v1/projects": {
  "201": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/ShownProject"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {},
  "409": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "error": {
      "type": "string"
     },
     "message": {
      "type": "string"
     },
     "code": {
      "type": "string"
     },
     "project": {
      "type": "object",
      "properties": {
       "id": {
        "type": "string"
       },
       "slug": {
        "type": "string"
       }
      },
      "required": [
       "id",
       "slug"
      ]
     }
    },
    "required": [
     "error",
     "message",
     "code",
     "project"
    ]
   },
   "codes": [
    "PROJECT_EXISTS",
    "SLUG_TAKEN"
   ]
  }
 },
 "POST /api/v1/push-hook/secret": {
  "201": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "path": {
        "type": "string"
       },
       "url": {
        "type": [
         "string",
         "null"
        ],
        "description": "Where deliveries go; null while this server's public address is not set."
       },
       "hosts": {
        "type": "array",
        "items": {
         "$ref": "#/components/schemas/PushHostToTell"
        }
       },
       "configured": {
        "type": "boolean"
       },
       "createdAt": {
        "type": [
         "string",
         "null"
        ]
       },
       "createdBy": {
        "type": [
         "string",
         "null"
        ]
       },
       "secret": {
        "type": "string"
       }
      },
      "required": [
       "path",
       "url",
       "hosts",
       "configured",
       "createdAt",
       "createdBy",
       "secret"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  }
 },
 "POST /api/v1/schedules": {
  "201": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/ScheduledReport"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {},
  "409": {}
 },
 "POST /api/v1/schedules/:id/run": {
  "202": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "files": {
        "type": "array",
        "items": {
         "type": "object"
        }
       },
       "id": {
        "type": "string"
       },
       "scheduleId": {
        "type": "string"
       },
       "project": {
        "type": "object",
        "properties": {
         "id": {
          "type": "string"
         },
         "name": {
          "type": "string"
         }
        },
        "required": [
         "id",
         "name"
        ],
        "description": "The project reported on, as it was named when the run started."
       },
       "reanalyzed": {
        "type": "boolean",
        "description": "Whether this run re-analyzed the project first."
       },
       "status": {
        "type": "string",
        "enum": [
         "completed",
         "failed",
         "generating"
        ]
       },
       "format": {
        "type": "string",
        "enum": [
         "json",
         "markdown",
         "html",
         "sarif"
        ],
        "description": "First requested format (kept for list views); every file is in `files`."
       },
       "opportunityCount": {
        "type": "number"
       },
       "startedAt": {
        "type": "string"
       },
       "completedAt": {
        "type": [
         "string",
         "null"
        ]
       },
       "durationMs": {
        "type": "number"
       },
       "sizeBytes": {
        "type": "number"
       },
       "error": {
        "type": [
         "string",
         "null"
        ]
       },
       "instance": {
        "type": "string",
        "description": "The server process that runs it (instance.ts): a restart closes it only once that process has stopped."
       }
      },
      "required": [
       "files",
       "id",
       "scheduleId",
       "project",
       "reanalyzed",
       "status",
       "format",
       "opportunityCount",
       "startedAt",
       "completedAt",
       "durationMs",
       "sizeBytes",
       "error"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "404": {},
  "429": {
   "codes": [
    "QUEUE_FULL"
   ]
  }
 },
 "POST /api/v1/setup": {
  "201": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "token": {
        "type": "string"
       },
       "user": {
        "$ref": "#/components/schemas/PublicUser"
       }
      },
      "required": [
       "token",
       "user"
      ]
     },
     "message": {
      "type": "string"
     }
    },
    "required": [
     "data",
     "message"
    ]
   }
  },
  "400": {},
  "403": {},
  "409": {}
 },
 "POST /api/v1/sso/callback/:provider": {
  "303": {},
  "404": {},
  "503": {}
 },
 "POST /api/v1/sso/exchange": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "token": {
        "type": "string"
       },
       "user": {
        "type": "object",
        "properties": {
         "id": {
          "type": "string"
         },
         "username": {
          "type": "string"
         },
         "email": {
          "type": "string"
         },
         "role": {
          "type": "string",
          "enum": [
           "admin",
           "analyst",
           "viewer"
          ]
         },
         "displayName": {
          "type": "string"
         }
        },
        "required": [
         "id",
         "username",
         "email",
         "role",
         "displayName"
        ]
       }
      },
      "required": [
       "token",
       "user"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "401": {
   "codes": [
    "SSO_CODE_INVALID"
   ]
  },
  "403": {}
 },
 "POST /api/v1/users/:id/password-link": {
  "201": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "id": {
        "type": "string"
       },
       "userId": {
        "type": "string"
       },
       "createdAt": {
        "type": "string"
       },
       "expiresAt": {
        "type": "string"
       },
       "token": {
        "type": "string"
       },
       "url": {
        "type": [
         "string",
         "null"
        ]
       }
      },
      "required": [
       "id",
       "userId",
       "createdAt",
       "expiresAt",
       "token",
       "url"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {},
  "404": {
   "codes": [
    "LINK_UNKNOWN"
   ]
  },
  "409": {
   "codes": [
    "ACCOUNT_DISABLED",
    "SSO_ACCOUNT"
   ]
  },
  "410": {
   "codes": [
    "LINK_EXPIRED"
   ]
  }
 },
 "POST /api/v1/webhooks": {
  "201": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/PublicWebhook"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "POST /api/v1/webhooks/:id/test": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "webhook": {
        "$ref": "#/components/schemas/PublicWebhook"
       },
       "delivery": {
        "$ref": "#/components/schemas/DeliveryResult"
       }
      },
      "required": [
       "webhook",
       "delivery"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "404": {}
 },
 "POST /mcp": {
  "200": {
   "media": [
    "application/json",
    "text/event-stream"
   ],
   "schema": {
    "$ref": "#/components/schemas/McpAnswer"
   }
  },
  "202": {},
  "400": {
   "media": [
    "application/json"
   ],
   "schema": {
    "$ref": "#/components/schemas/McpAnswer"
   }
  },
  "403": {},
  "404": {
   "media": [
    "application/json"
   ],
   "schema": {
    "$ref": "#/components/schemas/McpAnswer"
   }
  }
 },
 "POST /oauth/register": {
  "201": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "client_id": {
      "type": "string"
     },
     "client_name": {
      "type": "string"
     },
     "redirect_uris": {
      "type": "array",
      "items": {
       "type": "string"
      }
     },
     "client_id_issued_at": {
      "type": "number"
     },
     "token_endpoint_auth_method": {
      "type": "string",
      "enum": [
       "none"
      ]
     },
     "grant_types": {
      "type": "array",
      "items": {
       "type": "string"
      }
     },
     "response_types": {
      "type": "array",
      "items": {
       "type": "string"
      }
     }
    },
    "required": [
     "client_id",
     "client_name",
     "redirect_uris",
     "client_id_issued_at",
     "token_endpoint_auth_method",
     "grant_types",
     "response_types"
    ]
   }
  },
  "400": {
   "media": [
    "application/json"
   ],
   "schema": {
    "$ref": "#/components/schemas/OAuthError"
   }
  }
 },
 "POST /oauth/revoke": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object"
   }
  }
 },
 "POST /oauth/token": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "access_token": {
      "type": "string"
     },
     "token_type": {
      "type": "string",
      "enum": [
       "Bearer"
      ]
     },
     "expires_in": {
      "type": "number"
     },
     "refresh_token": {
      "type": "string"
     }
    },
    "required": [
     "access_token",
     "token_type",
     "expires_in",
     "refresh_token"
    ]
   }
  },
  "400": {
   "media": [
    "application/json"
   ],
   "schema": {
    "$ref": "#/components/schemas/OAuthError"
   }
  }
 },
 "PUT /api/v1/auth/change-password": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "message": {
      "type": "string"
     }
    },
    "required": [
     "message"
    ]
   }
  },
  "400": {},
  "401": {},
  "404": {},
  "429": {
   "codes": [
    "LOGIN_THROTTLED"
   ]
  }
 },
 "PUT /api/v1/connections/accounts": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/AccountListed"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "EMAIL_MISSING",
    "NOT_CONNECTABLE"
   ]
  },
  "422": {
   "codes": [
    "CONNECTION_REFUSED",
    "CONNECTION_UNREACHABLE"
   ]
  }
 },
 "PUT /api/v1/connections/projects/:project": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/ProjectTurned"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "NOT_CONNECTABLE"
   ]
  },
  "404": {
   "codes": [
    "UNKNOWN_PROJECT"
   ]
  },
  "409": {
   "codes": [
    "NO_ACCOUNT",
    "TOKEN_UNREADABLE"
   ]
  },
  "422": {
   "codes": [
    "CONNECTION_REFUSED",
    "CONNECTION_UNREACHABLE"
   ]
  }
 },
 "PUT /api/v1/git-credentials/:host": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/GitCredentialInfo"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {}
 },
 "PUT /api/v1/model": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "provider": {
        "type": "object",
        "properties": {
         "id": {
          "type": "string"
         },
         "name": {
          "type": "string"
         }
        },
        "required": [
         "id",
         "name"
        ]
       },
       "name": {
        "type": "string"
       },
       "base_url": {
        "type": [
         "string",
         "null"
        ]
       },
       "has_key": {
        "type": "boolean"
       },
       "from": {
        "type": "string",
        "enum": [
         "environment",
         "saved"
        ]
       },
       "saved_by": {
        "type": [
         "string",
         "null"
        ]
       },
       "saved_at": {
        "type": [
         "string",
         "null"
        ]
       }
      },
      "required": [
       "provider",
       "name",
       "base_url",
       "has_key",
       "from",
       "saved_by",
       "saved_at"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "409": {
   "codes": [
    "SET_BY_ENVIRONMENT"
   ]
  },
  "422": {
   "codes": [
    "MODEL_ADDRESS",
    "MODEL_ANSWER",
    "MODEL_KEY",
    "MODEL_UNKNOWN"
   ]
  }
 },
 "PUT /api/v1/production/source": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "project": {
        "type": "object",
        "properties": {
         "id": {
          "type": "string"
         },
         "name": {
          "type": "string"
         }
        },
        "required": [
         "id",
         "name"
        ]
       },
       "source": {
        "$ref": "#/components/schemas/ProductionSourceInfo"
       },
       "signals": {
        "anyOf": [
         {
          "$ref": "#/components/schemas/ProductionSignals"
         },
         {
          "type": "null"
         }
        ]
       }
      },
      "required": [
       "project",
       "source",
       "signals"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {
   "codes": [
    "INVALID_METRICS_URL",
    "PROJECT_REQUIRED"
   ]
  },
  "404": {
   "codes": [
    "NO_PROJECT",
    "UNKNOWN_PROJECT"
   ]
  }
 },
 "PUT /api/v1/projects/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/ShownProject"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {},
  "403": {},
  "404": {},
  "409": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "error": {
      "type": "string"
     },
     "message": {
      "type": "string"
     },
     "code": {
      "type": "string",
      "enum": [
       "PROJECT_EXISTS",
       "SLUG_TAKEN",
       "REPOSITORY_ANALYSED"
      ]
     },
     "project": {
      "type": "object",
      "properties": {
       "id": {
        "type": "string"
       },
       "slug": {
        "type": "string"
       }
      },
      "required": [
       "id",
       "slug"
      ]
     }
    },
    "required": [
     "error",
     "message",
     "code"
    ]
   },
   "codes": [
    "ANALYSIS_RUNNING",
    "PROJECT_EXISTS",
    "REPOSITORY_ANALYSED",
    "SLUG_TAKEN"
   ]
  }
 },
 "PUT /api/v1/rules/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "type": "object",
      "properties": {
       "id": {
        "type": "string"
       },
       "enabled": {
        "type": "boolean"
       },
       "disabled": {
        "type": "array",
        "items": {
         "type": "string"
        }
       }
      },
      "required": [
       "id",
       "enabled",
       "disabled"
      ]
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "404": {}
 },
 "PUT /api/v1/schedules/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/ScheduledReport"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {},
  "404": {}
 },
 "PUT /api/v1/sso/providers/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/SSOProvider"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "201": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/SSOProvider"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "400": {}
 },
 "PUT /api/v1/users/:id": {
  "200": {
   "media": [
    "application/json"
   ],
   "schema": {
    "type": "object",
    "properties": {
     "data": {
      "$ref": "#/components/schemas/PublicUser"
     }
    },
    "required": [
     "data"
    ]
   }
  },
  "404": {},
  "409": {
   "codes": [
    "EMAIL_TAKEN",
    "LAST_ADMIN",
    "OWN_ACCOUNT",
    "USERNAME_TAKEN"
   ]
  }
 }
};

/** The shapes answers are made of, by name. */
export const SHAPES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
 "About": {
  "description": "From T, pick a set of properties whose keys are in the union K",
  "type": "object",
  "properties": {
   "name": {
    "type": "string"
   },
   "id": {
    "type": "string"
   },
   "slug": {
    "type": "string"
   }
  },
  "required": [
   "name",
   "id",
   "slug"
  ]
 },
 "AccountListed": {
  "description": "An account as it is listed: where, whose, and since when; never the token.",
  "type": "object",
  "properties": {
   "system": {
    "type": "string",
    "enum": [
     "github",
     "gitlab",
     "bitbucket",
     "azure",
     "jira",
     "linear"
    ]
   },
   "host": {
    "type": "string"
   },
   "acts_as": {
    "type": "string",
    "description": "Whose token it is: what is done appears as theirs."
   },
   "api_url": {
    "type": "string"
   },
   "created_at": {
    "type": "string"
   },
   "created_by": {
    "type": "string"
   }
  },
  "required": [
   "system",
   "host",
   "acts_as",
   "api_url",
   "created_at",
   "created_by"
  ]
 },
 "AgentProvenance": {
  "type": "object",
  "properties": {
   "proposer": {
    "type": "string",
    "description": "What proposed this opportunity: `rule:<rule id>`."
   },
   "reasoning_trace": {
    "type": "string",
    "description": "The detection basis of the rule that proposed it."
   }
  },
  "required": [
   "proposer"
  ]
 },
 "AnalysisCoverage": {
  "type": "object",
  "properties": {
   "rules": {
    "type": "object",
    "properties": {
     "run": {
      "type": "number"
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "run",
     "total"
    ],
    "description": "Rules that ran, of the rules this analysis had: every rule, less those reading evidence it did not ask for."
   },
   "failed": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "id": {
       "type": "string"
      },
      "error": {
       "type": "string"
      }
     },
     "required": [
      "id",
      "error"
     ]
    },
    "description": "Analyzers that could not finish, with why."
   },
   "notRun": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Analyzers left out on purpose."
   },
   "disabledRules": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Rules turned off, in analyzers that ran."
   },
   "evidenceSkipped": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/EvidenceCoverageSkip"
    },
    "description": "Rules skipped because declared required evidence was not available. Absent in coverage recorded before it was."
   },
   "evidencePartial": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/EvidencePartial"
    },
    "description": "Rules that ran on evidence that shows what is there but not what is not: what they did not find was not checked. Absent in coverage recorded before it was."
   },
   "notAssessed": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/RuleNotAssessed"
    },
    "description": "Files a rule ran over but could not judge, and why: a finding that left them was not fixed. Absent when every rule judged every file it reads."
   },
   "asked": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "What the analysis asked outside the repository, each in a sentence (the lookup of known vulnerabilities: which database, about how many package versions). Absent when it asked nothing."
   },
   "notAsked": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/RuleNotAsked"
    },
    "description": "The rules that were no part of the analysis, each reading evidence it did not ask for (the lookup of known vulnerabilities, which sends what a project installs to an advisory database). They are not in `rules`, and are named beside it. Absent when the analysis had every rule, and in coverage recorded before it was kept."
   },
   "dimensions": {
    "type": "object",
    "properties": {
     "architecture": {
      "type": "object",
      "properties": {
       "run": {
        "type": "number"
       },
       "total": {
        "type": "number"
       }
      },
      "required": [
       "run",
       "total"
      ]
     },
     "security": {
      "type": "object",
      "properties": {
       "run": {
        "type": "number"
       },
       "total": {
        "type": "number"
       }
      },
      "required": [
       "run",
       "total"
      ]
     },
     "reliability": {
      "type": "object",
      "properties": {
       "run": {
        "type": "number"
       },
       "total": {
        "type": "number"
       }
      },
      "required": [
       "run",
       "total"
      ]
     },
     "developer_experience": {
      "type": "object",
      "properties": {
       "run": {
        "type": "number"
       },
       "total": {
        "type": "number"
       }
      },
      "required": [
       "run",
       "total"
      ]
     },
     "product": {
      "type": "object",
      "properties": {
       "run": {
        "type": "number"
       },
       "total": {
        "type": "number"
       }
      },
      "required": [
       "run",
       "total"
      ]
     },
     "data": {
      "type": "object",
      "properties": {
       "run": {
        "type": "number"
       },
       "total": {
        "type": "number"
       }
      },
      "required": [
       "run",
       "total"
      ]
     },
     "documentation": {
      "type": "object",
      "properties": {
       "run": {
        "type": "number"
       },
       "total": {
        "type": "number"
       }
      },
      "required": [
       "run",
       "total"
      ]
     },
     "ai": {
      "type": "object",
      "properties": {
       "run": {
        "type": "number"
       },
       "total": {
        "type": "number"
       }
      },
      "required": [
       "run",
       "total"
      ]
     },
     "operational": {
      "type": "object",
      "properties": {
       "run": {
        "type": "number"
       },
       "total": {
        "type": "number"
       }
      },
      "required": [
       "run",
       "total"
      ]
     }
    },
    "required": [
     "architecture",
     "security",
     "reliability",
     "developer_experience",
     "product",
     "data",
     "documentation",
     "ai",
     "operational"
    ],
    "description": "For each health dimension: its rules that ran, of its rules."
   },
   "complete": {
    "type": "boolean",
    "description": "Every rule ran, and the rules that read code read all of the project's source."
   },
   "code": {
    "type": "object",
    "properties": {
     "files": {
      "type": "number"
     },
     "read": {
      "type": "number"
     },
     "unread": {
      "type": "object",
      "additionalProperties": {
       "type": "number"
      }
     },
     "unknown": {
      "type": "object",
      "additionalProperties": {
       "type": "number"
      }
     }
    },
    "required": [
     "files",
     "read",
     "unread"
    ],
    "description": "The project's source files (product code in a programming language), how many of them the rules that read code read, and those they did not by language; where there is no code the product knows, the files of kinds nobody lists (`unknown`, by extension). Absent in coverage recorded before it was."
   },
   "unreadable": {
    "type": "object",
    "properties": {
     "count": {
      "type": "number"
     },
     "files": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/UnreadableFile"
      }
     }
    },
    "required": [
     "count",
     "files"
    ],
    "description": "The files that could not be read though the product reads their kind (a parser failed on one, or it held the reader longer than a file is given), whatever their role: how many, and the first `UNREADABLE_KEPT` of them by name, each with why. Absent when every file was read, and in coverage recorded before it was."
   },
   "productLines": {
    "type": "number",
    "description": "Lines of product source code that was read (not tests, fixtures, scripts, generated or vendored files, nor files in a language that is not parsed): the size the health index divides its points over. Absent in coverage recorded before it was, when the index uses the size its scale is set for."
   }
  },
  "required": [
   "rules",
   "failed",
   "notRun",
   "disabledRules",
   "dimensions",
   "complete"
  ]
 },
 "AnalysisSettings": {
  "type": "object",
  "properties": {
   "enabled_analyzers": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Analyzer IDs to run by default; absent = all."
   },
   "enable_reasoning": {
    "type": "boolean",
    "description": "Generate LLM explanations by default (requires LLM_API_KEY)."
   },
   "lookup_vulnerabilities": {
    "type": "boolean",
    "description": "Ask an advisory database (osv.dev) about what each project's lockfiles install, in every analysis on this server. Off unless an admin turns it on: it sends the names and versions of projects' dependencies to a third party. A repository whose own configuration asks for the lookup (`vulnerabilities.lookup`) gets it either way."
   },
   "keep_code": {
    "type": "boolean",
    "description": "Keep the lines of code each analysis' results point at, credentials redacted, so that whoever reads a result sees the code. On unless an admin turns it off, which also deletes what was kept; a repository can say no for itself (`output.code`)."
   },
   "assistant": {
    "type": "boolean",
    "description": "Whether people may ask in words, answered by the configured model from what they may read. On wherever a model is configured unless an admin turns it off; without a model there is nothing to turn on."
   },
   "keep_current": {
    "type": "boolean",
    "description": "Whether the server keeps projects current by itself: looks at each repository and analyzes again what is out of date (staying-current.ts). On unless an admin turns it off; a project can choose for itself."
   },
   "updated_at": {
    "type": "string"
   }
  }
 },
 "AnalyticsSummary": {
  "type": "object",
  "properties": {
   "analysis_runs": {
    "type": "number",
    "description": "On record: recent runs are all kept, of older ones the last that completed in each week (run-history.ts)."
   },
   "successful_runs": {
    "type": "number"
   },
   "total_findings": {
    "type": "number"
   },
   "open_opportunities": {
    "type": "number"
   },
   "opportunities_validated": {
    "type": "number",
    "description": "Fixes checked by re-analysis: the rule stopped reporting them after a tracked change, or after the code they were found in changed."
   },
   "no_longer_detected": {
    "type": "number",
    "description": "Stopped firing with neither, or under a rule that changed (not counted as fixes)."
   },
   "regressions": {
    "type": "number"
   },
   "health_score": {
    "type": [
     "number",
     "null"
    ]
   },
   "trends": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/TrendPoint"
    }
   }
  },
  "required": [
   "analysis_runs",
   "successful_runs",
   "total_findings",
   "open_opportunities",
   "opportunities_validated",
   "no_longer_detected",
   "regressions",
   "health_score",
   "trends"
  ]
 },
 "AnswerMessage": {
  "type": "object",
  "properties": {
   "id": {
    "type": "string"
   },
   "by": {
    "type": "string",
    "enum": [
     "assistant"
    ]
   },
   "text": {
    "type": "string",
    "description": "Markdown; its links are pages of the dashboard, or addresses that were read."
   },
   "at": {
    "type": "string"
   },
   "steps": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/Step"
    }
   },
   "cards": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/Card"
    }
   },
   "model": {
    "type": [
     "string",
     "null"
    ],
    "description": "The model that wrote it; null when none answered."
   },
   "unfinished": {
    "type": [
     "string",
     "null"
    ],
    "enum": [
     "failed",
     "stopped",
     "too_long",
     "too_many_steps",
     "budget_spent",
     null
    ],
    "description": "Why it is not whole; null when it is."
   },
   "why": {
    "type": [
     "string",
     "null"
    ],
    "description": "The same, in words."
   }
  },
  "required": [
   "id",
   "by",
   "text",
   "at",
   "steps",
   "cards",
   "model",
   "unfinished",
   "why"
  ]
 },
 "AuditEvent": {
  "description": "A single audit log event.",
  "type": "object",
  "properties": {
   "id": {
    "type": "string",
    "description": "Unique event identifier."
   },
   "timestamp": {
    "type": "string",
    "description": "ISO-8601 timestamp of when the request completed."
   },
   "userId": {
    "type": "string",
    "description": "Authenticated user ID, if present."
   },
   "username": {
    "type": "string",
    "description": "Authenticated username (derived from userId), if present."
   },
   "role": {
    "type": "string",
    "description": "Authenticated user role, if present."
   },
   "method": {
    "type": "string",
    "description": "HTTP method (GET, POST, PUT, PATCH, DELETE)."
   },
   "url": {
    "type": "string",
    "description": "Request URL path."
   },
   "statusCode": {
    "type": "number",
    "description": "HTTP response status code."
   },
   "action": {
    "type": "string",
    "enum": [
     "admin",
     "read",
     "write",
     "delete",
     "auth"
    ],
    "description": "Classified action."
   },
   "duration_ms": {
    "type": "number",
    "description": "Request duration in milliseconds."
   },
   "ip": {
    "type": "string",
    "description": "Client IP address."
   },
   "userAgent": {
    "type": "string",
    "description": "Client User-Agent header."
   },
   "resourceType": {
    "type": "string",
    "description": "Extracted resource type from the URL, if applicable."
   },
   "resourceId": {
    "type": "string",
    "description": "What it was done to: from the address, or what the route said it changed."
   }
  },
  "required": [
   "id",
   "timestamp",
   "method",
   "url",
   "statusCode",
   "action",
   "duration_ms",
   "ip",
   "userAgent"
  ]
 },
 "Backup": {
  "description": "A backup that was taken, or one found on disk.",
  "type": "object",
  "properties": {
   "name": {
    "type": "string"
   },
   "taken_at": {
    "type": "string"
   },
   "store": {
    "type": "string",
    "enum": [
     "sqlite",
     "postgres"
    ],
    "description": "What holds the server's state: a SQLite file copied here, or PostgreSQL (not copied here)."
   },
   "files": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/BackupFile"
    }
   },
   "bytes": {
    "type": "number"
   }
  },
  "required": [
   "name",
   "taken_at",
   "store",
   "files",
   "bytes"
  ]
 },
 "BackupFile": {
  "description": "One file of a backup.",
  "type": "object",
  "properties": {
   "file": {
    "type": "string"
   },
   "bytes": {
    "type": "number"
   }
  },
  "required": [
   "file",
   "bytes"
  ]
 },
 "BackupResult": {
  "description": "A backup just taken, with what was removed to keep the newest ones and what it leaves out.",
  "type": "object",
  "properties": {
   "directory": {
    "type": "string"
   },
   "removed": {
    "type": "array",
    "items": {
     "type": "string"
    }
   },
   "note": {
    "type": "string"
   },
   "name": {
    "type": "string"
   },
   "taken_at": {
    "type": "string"
   },
   "store": {
    "type": "string",
    "enum": [
     "sqlite",
     "postgres"
    ],
    "description": "What holds the server's state: a SQLite file copied here, or PostgreSQL (not copied here)."
   },
   "files": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/BackupFile"
    }
   },
   "bytes": {
    "type": "number"
   }
  },
  "required": [
   "directory",
   "removed",
   "name",
   "taken_at",
   "store",
   "files",
   "bytes"
  ]
 },
 "BriefedOpportunity": {
  "description": "An opportunity the brief names, as it is now, and what the brief says of it.",
  "type": "object",
  "properties": {
   "opportunity_id": {
    "type": "string"
   },
   "why": {
    "type": "string"
   },
   "title": {
    "type": "string"
   },
   "status": {
    "type": "string",
    "enum": [
     "proposed",
     "accepted",
     "rejected",
     "in_progress",
     "implemented",
     "validated",
     "archived"
    ]
   },
   "rank": {
    "type": [
     "number",
     "null"
    ]
   }
  },
  "required": [
   "opportunity_id",
   "why",
   "title",
   "status",
   "rank"
  ]
 },
 "Card": {
  "description": "A change an answer proposes: what it would do, which happens only if its person presses it.",
  "type": "object",
  "properties": {
   "id": {
    "type": "string"
   },
   "says": {
    "type": "string",
    "description": "What it does, in the words of the button that does the same."
   },
   "effect": {
    "type": "string",
    "enum": [
     "writes",
     "removes"
    ],
    "description": "Whether it changes something or removes it."
   },
   "about": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "title": {
       "type": "string"
      },
      "page": {
       "type": "string"
      }
     },
     "required": [
      "title",
      "page"
     ]
    },
    "description": "What it is about, each a page to read first."
   },
   "reason": {
    "type": [
     "string",
     "null"
    ],
    "description": "The reason that would be written with it."
   },
   "tool": {
    "type": "string"
   },
   "args": {
    "type": "object",
    "additionalProperties": {}
   },
   "state": {
    "type": "string",
    "enum": [
     "open",
     "failed",
     "done",
     "dismissed"
    ]
   },
   "why": {
    "type": [
     "string",
     "null"
    ],
    "description": "Why it failed."
   }
  },
  "required": [
   "id",
   "says",
   "effect",
   "about",
   "reason",
   "tool",
   "args",
   "state",
   "why"
  ]
 },
 "CategoryStat": {
  "type": "object",
  "properties": {
   "name": {
    "type": "string"
   },
   "count": {
    "type": "number"
   },
   "percentage": {
    "type": "number"
   }
  },
  "required": [
   "name",
   "count",
   "percentage"
  ]
 },
 "ChangeSince": {
  "description": "What became of one opportunity between two analyses, in the timeline's words; `new` is one that was first reported after the earlier of them.",
  "type": "object",
  "properties": {
   "type": {
    "type": "string",
    "enum": [
     "no_longer_detected",
     "progress",
     "recounted",
     "new",
     "fix_verified",
     "regression",
     "grew",
     "analysis",
     "analysis_failed"
    ]
   },
   "metadata": {
    "type": "object",
    "properties": {
     "opportunity_id": {
      "type": "string"
     },
     "rule_id": {
      "type": "string"
     },
     "before": {
      "type": "number"
     },
     "after": {
      "type": "number"
     },
     "suppressed": {
      "type": "number"
     },
     "cause": {
      "type": "string",
      "enum": [
       "suppressed",
       "rule_changed",
       "engine_changed",
       "not_judged",
       "code_unchanged"
      ]
     }
    },
    "required": [
     "opportunity_id",
     "rule_id",
     "before",
     "after"
    ],
    "description": "`suppressed`: of what left the count, how many a suppression in the repository took out. `cause`: why a count moved that shows no change to the code."
   },
   "id": {
    "type": "string"
   },
   "title": {
    "type": "string"
   },
   "description": {
    "type": "string"
   },
   "timestamp": {
    "type": "string"
   }
  },
  "required": [
   "type",
   "metadata",
   "id",
   "title",
   "description",
   "timestamp"
  ]
 },
 "Citation": {
  "type": "object",
  "properties": {
   "at": {
    "type": "string"
   },
   "quote": {
    "type": "string"
   }
  },
  "required": [
   "at",
   "quote"
  ]
 },
 "CodeExcerpt": {
  "type": "object",
  "properties": {
   "lines": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "n": {
       "type": "number"
      },
      "text": {
       "type": "string"
      }
     },
     "required": [
      "n",
      "text"
     ]
    }
   },
   "gap": {
    "type": "object",
    "properties": {
     "from": {
      "type": "number"
     },
     "to": {
      "type": "number"
     }
    },
    "required": [
     "from",
     "to"
    ],
    "description": "Lines left out of a construct too long to show whole."
   }
  },
  "required": [
   "lines"
  ]
 },
 "ComparisonResult": {
  "description": "Two runs' counts compared: the differences, and one sentence saying them.",
  "type": "object",
  "properties": {
   "finding_delta": {
    "type": "number",
    "description": "Findings of the latest run minus the baseline's."
   },
   "opportunity_delta": {
    "type": "number",
    "description": "Opportunities of the latest run minus the baseline's."
   },
   "summary": {
    "type": "string"
   }
  },
  "required": [
   "finding_delta",
   "opportunity_delta",
   "summary"
  ]
 },
 "ConnectionGroup": {
  "description": "An entity's connections of one kind: the relationships of one type, one way.",
  "type": "object",
  "properties": {
   "direction": {
    "type": "string",
    "enum": [
     "out",
     "in"
    ]
   },
   "type": {
    "type": "string",
    "enum": [
     "reviews",
     "imports",
     "exports",
     "calls",
     "contains",
     "implements",
     "extends",
     "overrides",
     "references",
     "instantiates",
     "uses_model",
     "uses_tool",
     "has_prompt",
     "invokes_agent",
     "retrieves_from",
     "embeds_with",
     "evaluates_with",
     "queries_table",
     "writes_to",
     "reads_from",
     "migrates",
     "depends_on",
     "deploys_to",
     "routes_to",
     "caches",
     "load_balances",
     "scales_with",
     "owns",
     "maintains",
     "triggers",
     "produces",
     "consumes",
     "transforms",
     "monitors",
     "alerts_on",
     "supersedes",
     "conflicts_with",
     "enables",
     "blocks",
     "tests",
     "validates",
     "authenticates",
     "rate_limits"
    ]
   },
   "label": {
    "type": "string",
    "description": "What they are in words, said from the entity: `Imports`, `Imported by`."
   },
   "total": {
    "type": "number",
    "description": "How many there are in all."
   },
   "connections": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "relationship": {
       "$ref": "#/components/schemas/Relationship"
      },
      "entity": {
       "$ref": "#/components/schemas/Entity"
      }
     },
     "required": [
      "relationship",
      "entity"
     ]
    },
    "description": "Those asked for, by the qualified name of the entity at the other end."
   }
  },
  "required": [
   "direction",
   "type",
   "label",
   "total",
   "connections"
  ]
 },
 "ConversationInShort": {
  "description": "A conversation in the list of its person's.",
  "type": "object",
  "properties": {
   "id": {
    "type": "string"
   },
   "title": {
    "type": "string",
    "description": "Its first question, in short."
   },
   "project": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/About"
     },
     {
      "type": "null"
     }
    ],
    "description": "The project it is about; null when it is about the workspace."
   },
   "createdAt": {
    "type": "string"
   },
   "updatedAt": {
    "type": "string"
   },
   "messages": {
    "type": "number"
   }
  },
  "required": [
   "id",
   "title",
   "project",
   "createdAt",
   "updatedAt",
   "messages"
  ]
 },
 "CoverageReport": {
  "description": "Coverage as every surface reports it (API, CLI --json, MCP): one shape.",
  "type": "object",
  "properties": {
   "recorded": {
    "type": "boolean",
    "description": "Whether the analysis recorded what it checked (one stored before the record existed did not)."
   },
   "complete": {
    "type": [
     "boolean",
     "null"
    ],
    "description": "Every rule ran; null when not recorded."
   },
   "conclusive": {
    "type": [
     "boolean",
     "null"
    ],
    "description": "No analyzer failed, no rule lacked required evidence and none ran on part of it; null when not recorded."
   },
   "rules": {
    "type": [
     "object",
     "null"
    ],
    "properties": {
     "run": {
      "type": "number"
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "run",
     "total"
    ],
    "description": "Rules that ran, of the rules the analysis had (every rule, less those in `not_asked`); null when not recorded."
   },
   "failed": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "id": {
       "type": "string"
      },
      "error": {
       "type": "string"
      }
     },
     "required": [
      "id",
      "error"
     ]
    },
    "description": "Analyzers that could not finish, and why."
   },
   "not_run": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Analyzers left out on purpose."
   },
   "disabled_rules": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Rules turned off."
   },
   "evidence_skipped": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "rule_id": {
       "type": "string"
      },
      "need_id": {
       "type": "string"
      },
      "state": {
       "type": "string",
       "enum": [
        "failed",
        "unavailable"
       ]
      },
      "reason": {
       "type": "string"
      }
     },
     "required": [
      "rule_id",
      "need_id",
      "state",
      "reason"
     ]
    },
    "description": "Rules skipped because required evidence was unavailable, in the report's own spelling."
   },
   "evidence_partial": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/RuleNeed"
    },
    "description": "Rules that ran on evidence that shows what is there but not what is not: what they did not find was not checked."
   },
   "asked": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "What the analysis asked outside the repository, each in a sentence."
   },
   "not_asked": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/RuleNeed"
    },
    "description": "Rules that were no part of the analysis, reading evidence it did not ask for: not counted in `rules`, and named here."
   },
   "not_assessed": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "rule_id": {
       "type": "string"
      },
      "files": {
       "type": "array",
       "items": {
        "type": "string"
       }
      },
      "reason": {
       "type": "string"
      }
     },
     "required": [
      "rule_id",
      "files",
      "reason"
     ]
    },
    "description": "Files a rule ran over but could not judge, and why: what it did not find there was not checked."
   },
   "code": {
    "type": [
     "object",
     "null"
    ],
    "properties": {
     "files": {
      "type": "number"
     },
     "read": {
      "type": "number"
     },
     "unread": {
      "type": "object",
      "additionalProperties": {
       "type": "number"
      }
     },
     "unknown": {
      "type": "object",
      "additionalProperties": {
       "type": "number"
      }
     }
    },
    "required": [
     "files",
     "read",
     "unread"
    ],
    "description": "The project's source files, how many the rules that read code read, and those they did not by language; null when not recorded."
   },
   "unreadable": {
    "type": [
     "object",
     "null"
    ],
    "properties": {
     "count": {
      "type": "number"
     },
     "files": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/UnreadableFile"
      }
     }
    },
    "required": [
     "count",
     "files"
    ],
    "description": "The files that could not be read, whatever their role: how many, and the first of them by name with why; null when every file was, or it was not recorded."
   },
   "product_lines": {
    "type": [
     "number",
     "null"
    ],
    "description": "Lines of product source code the analysis read (what the health index is divided over); null when not recorded."
   },
   "summary": {
    "type": "string",
    "description": "All of it, in words."
   }
  },
  "required": [
   "recorded",
   "complete",
   "conclusive",
   "rules",
   "failed",
   "not_run",
   "disabled_rules",
   "evidence_skipped",
   "evidence_partial",
   "asked",
   "not_asked",
   "not_assessed",
   "code",
   "unreadable",
   "product_lines",
   "summary"
  ]
 },
 "DebateRound": {
  "type": "object",
  "properties": {
   "lookups": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/Lookup"
    },
    "description": "What the repository was asked for this round (the first round's are chosen by rule; later ones were asked for by the debaters)."
   },
   "evidence": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "What was shown that had not been shown before, one label each (e.g. `definition of keep at src/a.ts:12-30`)."
   },
   "challenge": {
    "type": "object",
    "properties": {
     "stands": {
      "type": "boolean",
      "description": "The verdict stands against this evidence."
     },
     "verdict": {
      "type": "string",
      "enum": [
       "confirmed",
       "likely_false_positive",
       "unclear"
      ]
     },
     "reason": {
      "type": "string"
     },
     "cites": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/Citation"
      }
     },
     "ungrounded": {
      "type": "boolean",
      "description": "It proposed another verdict without citing a line it was shown, twice: an objection that is not grounded does not count."
     }
    },
    "required": [
     "stands",
     "verdict",
     "reason",
     "cites"
    ],
    "description": "The challenger's answer; absent when the exchange failed."
   },
   "defense": {
    "type": "object",
    "properties": {
     "concedes": {
      "type": "boolean"
     },
     "reason": {
      "type": "string"
     },
     "cites": {
      "type": "array",
      "items": {
       "$ref": "#/components/schemas/Citation"
      }
     },
     "ungrounded": {
      "type": "boolean",
      "description": "It held without citing a line it was shown, twice: a defense that is not grounded counts as conceding."
     }
    },
    "required": [
     "concedes",
     "reason",
     "cites"
    ],
    "description": "The answer to a challenge: conceding, or holding with the lines that answer it."
   }
  },
  "required": [
   "lookups",
   "evidence"
  ]
 },
 "DeliveryLogEntry": {
  "description": "A single webhook delivery log entry.",
  "type": "object",
  "properties": {
   "attempts": {
    "type": "number"
   },
   "webhook_id": {
    "type": "string"
   },
   "event": {
    "type": "string",
    "enum": [
     "analysis.complete",
     "analysis.failed",
     "opportunity.created",
     "outcome.grown",
     "outcome.regressed",
     "outcome.validated",
     "opportunity.updated",
     "report.generated",
     "test"
    ]
   },
   "timestamp": {
    "type": "string"
   },
   "status": {
    "type": "string",
    "enum": [
     "success",
     "failure"
    ]
   },
   "response_code": {
    "type": "number"
   },
   "duration_ms": {
    "type": "number",
    "description": "Duration of the delivery attempt in milliseconds."
   },
   "error": {
    "type": "string",
    "description": "Error message when the delivery failed."
   }
  },
  "required": [
   "webhook_id",
   "event",
   "timestamp",
   "status"
  ]
 },
 "DeliveryResult": {
  "description": "Result returned by `deliverWebhook`.",
  "type": "object",
  "properties": {
   "success": {
    "type": "boolean",
    "description": "Whether the HTTP request succeeded (2xx status)."
   },
   "status_code": {
    "type": "number",
    "description": "HTTP status code, or `undefined` when the request never completed."
   },
   "duration_ms": {
    "type": "number",
    "description": "Wall-clock duration of the delivery attempt in milliseconds."
   },
   "error": {
    "type": "string",
    "description": "Error message when the delivery failed."
   },
   "retry_after_s": {
    "type": "number",
    "description": "Seconds the receiver asked us to wait (Retry-After)."
   },
   "attempts": {
    "type": "number",
    "description": "Attempts made (1 = no retry)."
   }
  },
  "required": [
   "success",
   "duration_ms"
  ]
 },
 "Dependence": {
  "description": "What depends on an entity (`in`), or what it depends on (`out`).",
  "type": "object",
  "properties": {
   "direction": {
    "type": "string",
    "enum": [
     "out",
     "in"
    ]
   },
   "entity": {
    "$ref": "#/components/schemas/Entity",
    "description": "The entity it is answered for: the one asked about, or the file that holds it."
   },
   "notes": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Why that is not the one asked about, or why there is no answer."
   },
   "direct": {
    "type": "number",
    "description": "How many it is connected to directly,"
   },
   "all": {
    "type": "number",
    "description": "and in all, through others."
   },
   "by_type": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "type": {
       "type": "string",
       "enum": [
        "function",
        "file",
        "feature_flag",
        "repository",
        "model",
        "class",
        "module",
        "endpoint",
        "prompt",
        "agent",
        "tool",
        "dataset",
        "table",
        "collection",
        "query",
        "index",
        "dependency",
        "config",
        "secret",
        "mcp_server",
        "mcp_tool",
        "mcp_resource",
        "workflow",
        "pipeline",
        "job",
        "step",
        "user",
        "team",
        "organization",
        "incident",
        "alert",
        "cost_metric",
        "business_metric",
        "performance_metric",
        "infrastructure_resource",
        "deployment",
        "environment",
        "experiment",
        "evaluation",
        "document",
        "adr",
        "rfc",
        "api_contract"
       ]
      },
      "count": {
       "type": "number"
      }
     },
     "required": [
      "type",
      "count"
     ]
    },
    "description": "Of these, how many of each kind, the most first."
   },
   "nearest": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "entity": {
       "$ref": "#/components/schemas/Entity"
      },
      "steps": {
       "type": "number"
      }
     },
     "required": [
      "entity",
      "steps"
     ]
    },
    "description": "The nearest, each with the steps to it: 1 is direct."
   },
   "chain": {
    "type": [
     "array",
     "null"
    ],
    "items": {
     "$ref": "#/components/schemas/Entity"
    },
    "description": "The shortest way to the entity `to` asked for, from this one to it; null when none leads there."
   }
  },
  "required": [
   "direction",
   "entity",
   "notes",
   "direct",
   "all",
   "by_type",
   "nearest"
  ]
 },
 "EffortEstimate": {
  "type": "object",
  "properties": {
   "t_shirt": {
    "type": "string",
    "enum": [
     "xs",
     "s",
     "m",
     "l",
     "xl"
    ],
    "description": "Rough t-shirt size."
   },
   "skills_required": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Skills / expertise areas required."
   },
   "dependencies": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "IDs of prerequisite opportunities."
   },
   "estimated_hours": {
    "type": "number",
    "description": "Estimated engineering hours."
   },
   "estimated_days": {
    "type": "number",
    "description": "Estimated calendar days."
   }
  },
  "required": [
   "t_shirt",
   "skills_required",
   "dependencies"
  ]
 },
 "Entity": {
  "type": "object",
  "properties": {
   "id": {
    "type": "string",
    "description": "Globally unique identifier (UUID v4)."
   },
   "type": {
    "type": "string",
    "enum": [
     "function",
     "file",
     "feature_flag",
     "repository",
     "model",
     "class",
     "module",
     "endpoint",
     "prompt",
     "agent",
     "tool",
     "dataset",
     "table",
     "collection",
     "query",
     "index",
     "dependency",
     "config",
     "secret",
     "mcp_server",
     "mcp_tool",
     "mcp_resource",
     "workflow",
     "pipeline",
     "job",
     "step",
     "user",
     "team",
     "organization",
     "incident",
     "alert",
     "cost_metric",
     "business_metric",
     "performance_metric",
     "infrastructure_resource",
     "deployment",
     "environment",
     "experiment",
     "evaluation",
     "document",
     "adr",
     "rfc",
     "api_contract"
    ],
    "description": "Discriminated entity type."
   },
   "name": {
    "type": "string",
    "description": "Short human-readable name."
   },
   "qualified_name": {
    "type": "string",
    "description": "Fully qualified name (e.g. `repo:file:class:method`)."
   },
   "source": {
    "type": "string",
    "description": "Identifier of the collector that produced this entity."
   },
   "properties": {
    "type": "object",
    "additionalProperties": {},
    "description": "Arbitrary key-value properties specific to the entity type."
   },
   "tags": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Free-form tags for filtering and grouping."
   },
   "created_at": {
    "type": "string",
    "description": "ISO-8601 creation timestamp."
   },
   "updated_at": {
    "type": "string",
    "description": "ISO-8601 timestamp of when what is said of it last changed."
   },
   "description": {
    "type": "string",
    "description": "Optional longer description."
   },
   "source_location": {
    "$ref": "#/components/schemas/SourceLocationRef",
    "description": "Where in the source tree this entity was found."
   }
  },
  "required": [
   "id",
   "type",
   "name",
   "qualified_name",
   "source",
   "properties",
   "tags",
   "created_at",
   "updated_at"
  ]
 },
 "ErrorResponse": {
  "description": "What a refusal or a failure is answered with.",
  "type": "object",
  "properties": {
   "error": {
    "type": "string",
    "description": "HTTP's name for the status."
   },
   "message": {
    "type": "string",
    "description": "What is wrong, in words written for whoever asked."
   },
   "code": {
    "type": "string",
    "description": "The reason, for a program, where there is one (e.g. UNKNOWN_PROJECT)."
   },
   "statusCode": {
    "type": "number"
   },
   "requestId": {
    "type": "string",
    "description": "The request in the server's log."
   },
   "retryAfter": {
    "type": "number",
    "description": "Of a 429: the seconds until it is worth asking again, as the `Retry-After` header says it."
   }
  },
  "required": [
   "error",
   "message"
  ]
 },
 "EstimatedImpact": {
  "type": "object",
  "properties": {
   "summary": {
    "type": "string",
    "description": "One-line summary of the impact."
   },
   "quantification": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/QuantifiedImpact"
     },
     {
      "type": "object",
      "properties": {
       "status": {
        "type": "string",
        "enum": [
         "not_quantified"
        ]
       },
       "missing_data": {
        "type": "array",
        "items": {
         "type": "string"
        },
        "description": "Which data would allow quantification (e.g. \"LLM usage from Langfuse\")."
       }
      },
      "required": [
       "status",
       "missing_data"
      ]
     }
    ],
    "description": "Evidence-based quantification, or an explicit statement that there is none."
   },
   "metrics": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/ImpactMetric"
    },
    "description": "Quantified metrics affected by this opportunity."
   },
   "affected_services": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Service names affected."
   },
   "affected_users": {
    "type": "string",
    "description": "Description of affected user segment."
   },
   "business_value": {
    "type": "string",
    "description": "Qualitative business value statement."
   },
   "interest_rate": {
    "type": "string",
    "description": "Cost of inaction per unit time (compound interest metaphor)."
   }
  }
 },
 "Evidence": {
  "type": "object",
  "properties": {
   "id": {
    "type": "string",
    "description": "Globally unique identifier (UUID v4)."
   },
   "type": {
    "type": "string",
    "enum": [
     "code",
     "telemetry",
     "metric",
     "trace",
     "log",
     "test",
     "review",
     "ticket",
     "benchmark",
     "historical"
    ],
    "description": "Kind of evidence."
   },
   "source": {
    "type": "string",
    "description": "Human-readable source label (e.g. collector or analyzer ID)."
   },
   "description": {
    "type": "string",
    "description": "Natural language description of the evidence."
   },
   "entity_ids": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "IDs of knowledge-graph entities this evidence relates to."
   },
   "collected_at": {
    "type": "string",
    "description": "ISO-8601 timestamp of when this evidence was collected."
   },
   "confidence": {
    "type": "number",
    "description": "Confidence in the evidence quality (0–1)."
   },
   "data": {
    "type": "object",
    "additionalProperties": {},
    "description": "Arbitrary structured data payload."
   }
  },
  "required": [
   "id",
   "type",
   "source",
   "description",
   "entity_ids",
   "collected_at",
   "confidence"
  ]
 },
 "EvidenceCoverageSkip": {
  "type": "object",
  "properties": {
   "ruleId": {
    "type": "string"
   },
   "needId": {
    "type": "string"
   },
   "state": {
    "type": "string",
    "enum": [
     "failed",
     "unavailable"
    ]
   },
   "reason": {
    "type": "string"
   }
  },
  "required": [
   "ruleId",
   "needId",
   "state",
   "reason"
  ]
 },
 "EvidencePartial": {
  "description": "A rule that ran on evidence that can show what is there, not what is not.",
  "type": "object",
  "properties": {
   "ruleId": {
    "type": "string"
   },
   "needId": {
    "type": "string"
   },
   "reason": {
    "type": "string"
   }
  },
  "required": [
   "ruleId",
   "needId",
   "reason"
  ]
 },
 "ExplanationOutcome": {
  "description": "What the reasoning step of a run did.",
  "type": "object",
  "properties": {
   "requested": {
    "type": "boolean",
    "description": "Whether the run asked for the model's readings (the request, or the analysis default)."
   },
   "considered": {
    "type": "number",
    "description": "Open opportunities the step covered (every one: decided opportunities are not asked about again)."
   },
   "explained": {
    "type": "number",
    "description": "Explanations written by the model in this run."
   },
   "reused": {
    "type": "number",
    "description": "Explanations kept from an earlier run: the same input, so the model was not asked again."
   },
   "failed": {
    "type": "number"
   },
   "stale_dropped": {
    "type": "number",
    "description": "Explanations dropped because what they described changed."
   },
   "model": {
    "type": "string",
    "description": "The model that answered."
   },
   "error": {
    "type": "string",
    "description": "Why the step did not run, or the first failure."
   },
   "failures": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "opportunity_id": {
       "type": "string"
      },
      "error": {
       "type": "string"
      }
     },
     "required": [
      "opportunity_id",
      "error"
     ]
    },
    "description": "Each opportunity left without an explanation by a failure, and why (the next run tries again)."
   },
   "duration_ms": {
    "type": "number",
    "description": "How long the step took in this run, in milliseconds, when the model was asked: part of the run's duration, and most of it on a first run."
   },
   "usage": {
    "type": "object",
    "properties": {
     "input_tokens": {
      "type": "number"
     },
     "output_tokens": {
      "type": "number"
     }
    },
    "required": [
     "input_tokens",
     "output_tokens"
    ],
    "description": "Tokens the model was sent and wrote in this run, every part together (none when everything was reused)."
   },
   "debate": {
    "type": "object",
    "properties": {
     "debated": {
      "type": "number"
     },
     "reused": {
      "type": "number"
     },
     "upheld": {
      "type": "number"
     },
     "changed": {
      "type": "number"
     },
     "disputed": {
      "type": "number"
     },
     "unresolved": {
      "type": "number"
     },
     "stale_dropped": {
      "type": "number"
     },
     "error": {
      "type": "string",
      "description": "The first failure, when a debate could not finish (the next run holds it again)."
     }
    },
    "required": [
     "debated",
     "reused",
     "upheld",
     "changed",
     "disputed",
     "unresolved",
     "stale_dropped"
    ],
    "description": "The debate on verdicts: how many the model debated in this run, how many debates were kept from an earlier one (the code they read unchanged) or dropped (it changed), and how the debated verdicts of the open opportunities stand, whichever run debated them."
   },
   "brief": {
    "type": "object",
    "properties": {
     "status": {
      "type": "string",
      "enum": [
       "failed",
       "none",
       "reused",
       "written"
      ]
     },
     "error": {
      "type": "string"
     }
    },
    "required": [
     "status"
    ],
    "description": "What happened to the analysis brief (requested runs only); `none` when no opportunity was open."
   }
  },
  "required": [
   "requested",
   "considered",
   "explained",
   "reused",
   "failed",
   "stale_dropped"
  ]
 },
 "FailedRun": {
  "description": "A run that did not complete, and why.",
  "type": "object",
  "properties": {
   "status": {
    "type": "string",
    "enum": [
     "error"
    ]
   },
   "error": {
    "type": "string"
   },
   "findingCount": {
    "type": "number",
    "enum": [
     0
    ]
   },
   "opportunityCount": {
    "type": "number",
    "enum": [
     0
    ]
   },
   "id": {
    "type": "string",
    "description": "Unique run identifier."
   },
   "startedAt": {
    "type": "string",
    "description": "ISO-8601 timestamp of when the analysis started."
   },
   "completedAt": {
    "type": "string",
    "description": "ISO-8601 timestamp of when the analysis completed."
   },
   "durationMs": {
    "type": "number",
    "description": "Duration in milliseconds."
   },
   "includeReasoning": {
    "type": "boolean",
    "description": "Whether reasoning was included."
   }
  },
  "required": [
   "status",
   "error",
   "findingCount",
   "opportunityCount",
   "id",
   "startedAt",
   "completedAt",
   "durationMs",
   "includeReasoning"
  ]
 },
 "Finding": {
  "type": "object",
  "properties": {
   "id": {
    "type": "string",
    "description": "Globally unique identifier (UUID v4)."
   },
   "analyzer_id": {
    "type": "string",
    "description": "Identifier of the analyzer that produced this finding."
   },
   "title": {
    "type": "string",
    "description": "Human-readable title."
   },
   "description": {
    "type": "string",
    "description": "Detailed description of the finding."
   },
   "severity": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info"
    ],
    "description": "Severity / priority."
   },
   "category": {
    "type": "string",
    "enum": [
     "architecture",
     "performance",
     "security",
     "cost",
     "ai_quality",
     "reliability",
     "ux",
     "accessibility",
     "privacy",
     "compliance",
     "developer_experience",
     "product",
     "data",
     "documentation",
     "infrastructure"
    ],
    "description": "High-level category."
   },
   "evidence": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/Evidence"
    },
    "description": "Supporting evidence."
   },
   "locations": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/SourceLocation"
    },
    "description": "Relevant source locations."
   },
   "confidence": {
    "type": "number",
    "description": "Analyzer's confidence in this finding (0–1)."
   },
   "tags": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Tags for filtering and grouping."
   },
   "created_at": {
    "type": "string",
    "description": "ISO-8601 creation timestamp."
   },
   "suggested_fix": {
    "type": "string",
    "description": "Optional suggestion for how to fix the issue."
   },
   "estimated_impact": {
    "$ref": "#/components/schemas/EstimatedImpact",
    "description": "Partial impact estimate (may be incomplete at finding stage)."
   },
   "metadata": {
    "type": "object",
    "additionalProperties": {},
    "description": "Arbitrary structured metadata from the analyzer."
   }
  },
  "required": [
   "id",
   "analyzer_id",
   "title",
   "description",
   "severity",
   "category",
   "evidence",
   "locations",
   "confidence",
   "tags",
   "created_at"
  ]
 },
 "FindingDebate": {
  "type": "object",
  "properties": {
   "outcome": {
    "type": "string",
    "enum": [
     "upheld",
     "changed",
     "disputed",
     "unresolved"
    ]
   },
   "first": {
    "type": "object",
    "properties": {
     "verdict": {
      "type": "string",
      "enum": [
       "confirmed",
       "likely_false_positive",
       "unclear"
      ]
     },
     "reason": {
      "type": "string"
     }
    },
    "required": [
     "verdict",
     "reason"
    ],
    "description": "The first reading, before the debate."
   },
   "rounds": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/DebateRound"
    }
   },
   "model": {
    "type": "string"
   },
   "generated_at": {
    "type": "string"
   },
   "input_hash": {
    "type": "string",
    "description": "SHA-256 of the reading it debated and every piece of evidence shown: the debate stands while they are unchanged."
   },
   "error": {
    "type": "string",
    "description": "Why the debate could not finish, when unresolved."
   }
  },
  "required": [
   "outcome",
   "first",
   "rounds",
   "model",
   "generated_at",
   "input_hash"
  ]
 },
 "FindingReading": {
  "type": "object",
  "properties": {
   "location": {
    "type": "string"
   },
   "verdict": {
    "type": "string",
    "enum": [
     "confirmed",
     "likely_false_positive",
     "unclear"
    ]
   },
   "reason": {
    "type": "string"
   },
   "debate": {
    "$ref": "#/components/schemas/FindingDebate"
   },
   "rests_on": {
    "type": "string",
    "description": "SHA-256 of what the reading rests on: the rule and what it says is at stake, and the code at this place, without the numbers of its lines. The reading stands while they are the same, whatever becomes of the others."
   }
  },
  "required": [
   "location",
   "verdict",
   "reason"
  ]
 },
 "FindingsCounted": {
  "description": "What a listing of findings counts, under the filter the listing is asked by: how many it holds, and of each thing it can be narrowed by (how severe, the category, the analyzer, the rule) how many findings each value has with every other part of the filter kept. So the counts beside a list are the list's, and what a choice offers is what choosing it would give: asked for one directory, the rules are those that found something there, and with one of them chosen the others are still offered.",
  "type": "object",
  "properties": {
   "total": {
    "type": "number"
   },
   "by_severity": {
    "type": "object",
    "additionalProperties": {
     "type": "number"
    }
   },
   "by_category": {
    "type": "object",
    "additionalProperties": {
     "type": "number"
    }
   },
   "by_analyzer": {
    "type": "object",
    "additionalProperties": {
     "type": "number"
    }
   },
   "by_rule": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/RuleFound"
    },
    "description": "The rules that found something, the one with the most findings first."
   }
  },
  "required": [
   "total",
   "by_severity",
   "by_category",
   "by_analyzer",
   "by_rule"
  ]
 },
 "Fix": {
  "description": "What hands an opportunity to a coding agent: the prompt, and the repository on GitHub it is of, when it is there.",
  "type": "object",
  "properties": {
   "prompt": {
    "type": "string"
   },
   "github": {
    "type": [
     "string",
     "null"
    ]
   }
  },
  "required": [
   "prompt",
   "github"
  ]
 },
 "FixAsked": {
  "description": "A fix that was asked for, as its opportunity's page reads it.",
  "type": "object",
  "properties": {
   "finding_id": {
    "type": "string"
   },
   "state": {
    "type": "string",
    "enum": [
     "failed",
     "written",
     "writing"
    ],
    "description": "`written` whether or not the rules proved it: `fix.proven` says which."
   },
   "stage": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/FixStage"
     },
     {
      "type": "null"
     }
    ],
    "description": "What is being done, and at which answer of the model; null when nothing is."
   },
   "asked_by": {
    "type": [
     "string",
     "null"
    ]
   },
   "asked_at": {
    "type": "string"
   },
   "why": {
    "type": [
     "string",
     "null"
    ],
    "description": "Why it could not be written; null when it was, or is being."
   },
   "fix": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/WrittenFix"
     },
     {
      "type": "null"
     }
    ]
   },
   "outdated": {
    "type": "boolean",
    "description": "Whether the project was analyzed at another commit since: the change may no longer apply."
   },
   "meets": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/FixMet"
    },
    "description": "Other proven fixes kept for this project that are written against the same lines: once one is made, the others no longer go in."
   },
   "pull_request": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/PullRequest"
     },
     {
      "type": "null"
     }
    ],
    "description": "The pull request it was opened as; null when it was not."
   }
  },
  "required": [
   "finding_id",
   "state",
   "stage",
   "asked_by",
   "asked_at",
   "why",
   "fix",
   "outdated",
   "meets",
   "pull_request"
  ]
 },
 "FixMet": {
  "description": "Another fix written against lines this one is written against.",
  "type": "object",
  "properties": {
   "opportunity": {
    "type": "string"
   },
   "title": {
    "type": "string"
   },
   "finding_id": {
    "type": "string"
   },
   "files": {
    "type": "array",
    "items": {
     "type": "string"
    }
   }
  },
  "required": [
   "opportunity",
   "title",
   "finding_id",
   "files"
  ]
 },
 "FixStage": {
  "description": "What is being done, and at which answer.",
  "type": "object",
  "properties": {
   "is": {
    "type": "string",
    "enum": [
     "writing",
     "reading",
     "looking",
     "proving"
    ]
   },
   "answer": {
    "type": "number"
   }
  },
  "required": [
   "is",
   "answer"
  ]
 },
 "FoundInProject": {
  "description": "What a rule found in one of the projects.",
  "type": "object",
  "properties": {
   "project": {
    "$ref": "#/components/schemas/About"
   },
   "opportunity": {
    "type": "string",
    "description": "The opportunity's id."
   },
   "places": {
    "type": "number",
    "description": "In how many places it is now; none once it is fixed."
   },
   "state": {
    "type": "string",
    "enum": [
     "open",
     "accepted",
     "false_positive",
     "fixed",
     "set_aside"
    ]
   }
  },
  "required": [
   "project",
   "opportunity",
   "places",
   "state"
  ]
 },
 "GateHit": {
  "description": "An open opportunity the gate fails on or warns about.",
  "type": "object",
  "properties": {
   "id": {
    "type": "string",
    "description": "The opportunity."
   },
   "title": {
    "type": "string"
   },
   "severity": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info"
    ]
   },
   "category": {
    "type": "string",
    "enum": [
     "architecture",
     "performance",
     "security",
     "cost",
     "ai_quality",
     "reliability",
     "ux",
     "accessibility",
     "privacy",
     "compliance",
     "developer_experience",
     "product",
     "data",
     "documentation",
     "infrastructure"
    ]
   },
   "rule": {
    "type": [
     "string",
     "null"
    ],
    "description": "The rule that found it, when it names one."
   },
   "threshold": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info"
    ],
    "description": "The threshold it reached."
   },
   "stated_by": {
    "type": "string",
    "enum": [
     "project",
     "rule",
     "category"
    ],
    "description": "Where that threshold is stated."
   },
   "because": {
    "type": "string",
    "enum": [
     "open",
     "added"
    ],
    "description": "What reached the threshold: `added`, the places the code added to what was there when it was first found; `open`, the opportunity as it stands, whenever it came."
   },
   "places": {
    "type": "object",
    "properties": {
     "now": {
      "type": "number"
     },
     "were": {
      "type": "number"
     },
     "in": {
      "type": "array",
      "items": {
       "type": "string"
      }
     }
    },
    "required": [
     "now",
     "were",
     "in"
    ],
    "description": "Of `added`: how many places it has at the threshold's severity or above, how many of them were there, and the files that hold what was added."
   }
  },
  "required": [
   "id",
   "title",
   "severity",
   "category",
   "rule",
   "threshold",
   "stated_by",
   "because"
  ]
 },
 "GateLevels": {
  "type": "object",
  "properties": {
   "fail_on": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info",
     "none"
    ],
    "description": "At or above this severity an open opportunity fails the gate, whenever it came."
   },
   "fail_on_added": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info",
     "none"
    ],
    "description": "At or above this severity what the code added to an opportunity fails the gate. Left out beside a `fail_on`: that one."
   },
   "warn_on": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info",
     "none"
    ],
    "description": "At or above this severity (and below `fail_on`) it warns."
   }
  }
 },
 "GateRules": {
  "type": "object",
  "properties": {
   "fail_on": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info",
     "none"
    ]
   },
   "fail_on_added": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info",
     "none"
    ]
   },
   "warn_on": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info",
     "none"
    ],
    "description": "At or above this severity an open opportunity that does not fail warns (default `medium`)."
   },
   "categories": {
    "type": "object",
    "properties": {
     "architecture": {
      "$ref": "#/components/schemas/GateLevels"
     },
     "performance": {
      "$ref": "#/components/schemas/GateLevels"
     },
     "security": {
      "$ref": "#/components/schemas/GateLevels"
     },
     "cost": {
      "$ref": "#/components/schemas/GateLevels"
     },
     "ai_quality": {
      "$ref": "#/components/schemas/GateLevels"
     },
     "reliability": {
      "$ref": "#/components/schemas/GateLevels"
     },
     "ux": {
      "$ref": "#/components/schemas/GateLevels"
     },
     "accessibility": {
      "$ref": "#/components/schemas/GateLevels"
     },
     "privacy": {
      "$ref": "#/components/schemas/GateLevels"
     },
     "compliance": {
      "$ref": "#/components/schemas/GateLevels"
     },
     "developer_experience": {
      "$ref": "#/components/schemas/GateLevels"
     },
     "product": {
      "$ref": "#/components/schemas/GateLevels"
     },
     "data": {
      "$ref": "#/components/schemas/GateLevels"
     },
     "documentation": {
      "$ref": "#/components/schemas/GateLevels"
     },
     "infrastructure": {
      "$ref": "#/components/schemas/GateLevels"
     }
    },
    "description": "Thresholds of a category's opportunities."
   },
   "rules": {
    "type": "object",
    "additionalProperties": {
     "$ref": "#/components/schemas/GateLevels"
    },
    "description": "Thresholds of one rule's opportunity, by rule ID (`security.sql-injection`)."
   }
  },
  "required": [
   "fail_on",
   "fail_on_added",
   "warn_on",
   "categories",
   "rules"
  ]
 },
 "GateRulesInForce": {
  "description": "Where the rules in force come from.",
  "type": "object",
  "properties": {
   "rules": {
    "$ref": "#/components/schemas/GateRules"
   },
   "source": {
    "type": "string",
    "enum": [
     "default",
     "repository",
     "run"
    ],
    "description": "`default`: the project states none; `repository`: its configuration file; `run`: this run's `--fail-on`, over either."
   },
   "file": {
    "type": "string",
    "description": "The configuration file they were read from, relative to the project root."
   },
   "problem": {
    "type": "string",
    "description": "Why the project's own rules could not be read, when they could not: the gate then fails, saying so."
   }
  },
  "required": [
   "rules",
   "source"
  ]
 },
 "GitCredentialInfo": {
  "type": "object",
  "properties": {
   "host": {
    "type": "string"
   },
   "username": {
    "type": "string"
   },
   "createdAt": {
    "type": "string"
   },
   "updatedAt": {
    "type": "string"
   },
   "createdBy": {
    "type": "string"
   },
   "lastUsedAt": {
    "type": [
     "string",
     "null"
    ]
   }
  },
  "required": [
   "host",
   "username",
   "createdAt",
   "updatedAt",
   "createdBy",
   "lastUsedAt"
  ]
 },
 "Impact": {
  "type": "object",
  "properties": {
   "summary": {
    "type": "string",
    "description": "One-line summary of the impact."
   },
   "metrics": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/ImpactMetric"
    },
    "description": "Quantified metrics affected by this opportunity."
   },
   "affected_services": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Service names affected."
   },
   "quantification": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/QuantifiedImpact"
     },
     {
      "type": "object",
      "properties": {
       "status": {
        "type": "string",
        "enum": [
         "not_quantified"
        ]
       },
       "missing_data": {
        "type": "array",
        "items": {
         "type": "string"
        },
        "description": "Which data would allow quantification (e.g. \"LLM usage from Langfuse\")."
       }
      },
      "required": [
       "status",
       "missing_data"
      ]
     }
    ],
    "description": "Evidence-based quantification, or an explicit statement that there is none."
   },
   "affected_users": {
    "type": "string",
    "description": "Description of affected user segment."
   },
   "business_value": {
    "type": "string",
    "description": "Qualitative business value statement."
   },
   "interest_rate": {
    "type": "string",
    "description": "Cost of inaction per unit time (compound interest metaphor)."
   }
  },
  "required": [
   "summary",
   "metrics",
   "affected_services"
  ]
 },
 "ImpactMetric": {
  "type": "object",
  "properties": {
   "name": {
    "type": "string"
   },
   "current_value": {
    "anyOf": [
     {
      "type": "string"
     },
     {
      "type": "number"
     }
    ]
   },
   "expected_value": {
    "anyOf": [
     {
      "type": "string"
     },
     {
      "type": "number"
     }
    ]
   },
   "change_percent": {
    "type": "number"
   },
   "direction": {
    "type": "string",
    "enum": [
     "increase",
     "decrease",
     "unchanged"
    ]
   }
  },
  "required": [
   "name"
  ]
 },
 "InboxItem": {
  "type": "object",
  "properties": {
   "id": {
    "type": "string"
   },
   "title": {
    "type": "string"
   },
   "severity": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info"
    ]
   },
   "category": {
    "type": "string",
    "enum": [
     "architecture",
     "performance",
     "security",
     "cost",
     "ai_quality",
     "reliability",
     "ux",
     "accessibility",
     "privacy",
     "compliance",
     "developer_experience",
     "product",
     "data",
     "documentation",
     "infrastructure"
    ]
   },
   "status": {
    "type": "string",
    "enum": [
     "proposed",
     "accepted",
     "rejected",
     "in_progress",
     "implemented",
     "validated",
     "archived"
    ]
   },
   "ranking": {
    "$ref": "#/components/schemas/Ranking",
    "description": "Where it ranks among the open ones and what its priority is made of."
   },
   "confidence": {
    "type": "number"
   },
   "effort_hours": {
    "type": [
     "number",
     "null"
    ]
   },
   "places": {
    "type": "number",
    "description": "How many places it was found in, and the first of them, named: `src/a.ts:12`, `SECURITY.md (missing)`."
   },
   "first_place": {
    "type": [
     "string",
     "null"
    ]
   },
   "why": {
    "type": "string",
    "description": "Why it stands in its section, in a sentence."
   },
   "action": {
    "type": [
     "string",
     "null"
    ],
    "enum": [
     "fix",
     "analyze",
     "decide",
     null
    ]
   },
   "next": {
    "type": "string",
    "description": "The action in words, for a surface that has no button for it; of one that waits for time, when it can be known. Empty otherwise when nothing is asked."
   }
  },
  "required": [
   "id",
   "title",
   "severity",
   "category",
   "status",
   "ranking",
   "confidence",
   "effort_hours",
   "places",
   "first_place",
   "why",
   "action",
   "next"
  ]
 },
 "InboxSection": {
  "type": "object",
  "properties": {
   "key": {
    "type": "string",
    "enum": [
     "verified",
     "came_back",
     "fails_gate",
     "to_decide",
     "to_fix",
     "to_verify",
     "to_wait",
     "to_know",
     "gone"
    ]
   },
   "title": {
    "type": "string"
   },
   "says": {
    "type": "string"
   },
   "items": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/InboxItem"
    },
    "description": "In rank order; the closed ones by severity."
   }
  },
  "required": [
   "key",
   "title",
   "says",
   "items"
  ]
 },
 "IssuesOfProject": {
  "description": "A project's opportunities worked as issues.",
  "type": "object",
  "properties": {
   "place": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/Place"
     },
     {
      "type": "null"
     }
    ],
    "description": "Where they go; null while nothing was chosen and its repository has no tracker that is connected."
   },
   "own": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/Place"
     },
     {
      "type": "null"
     }
    ],
    "description": "Where its repository's own system tracks its work; null for one in none, and for a system that tracks none."
   },
   "last_error": {
    "type": [
     "object",
     "null"
    ],
    "properties": {
     "at": {
      "type": "string"
     },
     "message": {
      "type": "string"
     }
    },
    "required": [
     "at",
     "message"
    ],
    "description": "The last call that failed; null once one works."
   },
   "to_open": {
    "type": "number",
    "description": "What the issues do not say yet: those that turning this on opens or reopens."
   },
   "to_close": {
    "type": "number",
    "description": "And those it closes."
   },
   "public": {
    "type": [
     "boolean",
     "null"
    ],
    "description": "Whether anyone can read that place, as last asked; null before it was."
   },
   "withheld": {
    "type": "number",
    "description": "Security and privacy opportunities taken on that are not opened as issues: anyone reads the place, or that was not asked yet."
   },
   "open": {
    "type": "number"
   },
   "closed": {
    "type": "number"
   },
   "on": {
    "type": "boolean"
   },
   "since": {
    "type": [
     "string",
     "null"
    ]
   },
   "by": {
    "type": [
     "string",
     "null"
    ]
   }
  },
  "required": [
   "place",
   "own",
   "last_error",
   "to_open",
   "to_close",
   "public",
   "withheld",
   "open",
   "closed",
   "on",
   "since",
   "by"
  ]
 },
 "Judged": {
  "description": "What reviewers judged of a rule's findings, read against the code: true, false, or true as written and arguable as a problem.",
  "type": "object",
  "properties": {
   "true_positive": {
    "type": "number"
   },
   "false_positive": {
    "type": "number"
   },
   "debatable": {
    "type": "number"
   }
  },
  "required": [
   "true_positive",
   "false_positive",
   "debatable"
  ]
 },
 "KnownName": {
  "description": "What the rest of the world calls a problem: the names people search for (\"SSRF\"), and the entries of the catalogs other tools report by (`CWE-918`, `WCAG 1.1.1`). An entry has an address in its catalog and a tag that readers of SARIF know, said here once so that no surface makes its own.",
  "type": "object",
  "properties": {
   "name": {
    "type": "string"
   },
   "address": {
    "type": "string",
    "description": "Where its catalog describes it, for an entry of one."
   },
   "tag": {
    "type": "string",
    "description": "As readers of SARIF (GitHub code scanning) know an entry of a catalog."
   }
  },
  "required": [
   "name"
  ]
 },
 "Lines": {
  "description": "Lines of a file, from one to another.",
  "type": "object",
  "properties": {
   "from": {
    "type": "number"
   },
   "to": {
    "type": "number"
   }
  },
  "required": [
   "from",
   "to"
  ]
 },
 "ListedEntity": {
  "description": "An entity as a listing gives it: with how many entities depend on it directly.",
  "allOf": [
   {
    "$ref": "#/components/schemas/Entity"
   },
   {
    "type": "object",
    "properties": {
     "dependents": {
      "type": "number"
     }
    },
    "required": [
     "dependents"
    ]
   }
  ]
 },
 "ListedModel": {
  "type": "object",
  "properties": {
   "id": {
    "type": "string"
   },
   "name": {
    "type": "string"
   }
  },
  "required": [
   "id",
   "name"
  ]
 },
 "Liveness": {
  "description": "A server that answers, as it says so.",
  "type": "object",
  "properties": {
   "status": {
    "type": "string",
    "enum": [
     "ok"
    ]
   },
   "timestamp": {
    "type": "string"
   },
   "uptime": {
    "type": "number"
   },
   "version": {
    "type": "string"
   },
   "commit": {
    "type": [
     "string",
     "null"
    ]
   }
  },
  "required": [
   "status",
   "timestamp",
   "uptime",
   "version",
   "commit"
  ]
 },
 "Look": {
  "description": "What the server saw when it last looked at a project.",
  "type": "object",
  "properties": {
   "at": {
    "type": "string"
   },
   "found": {
    "type": "string",
    "enum": [
     "current",
     "analyzed",
     "failed",
     "resting",
     "unreachable"
    ],
    "description": "`current`: nothing to do. `analyzed`: it was out of date, and was analyzed again. `resting`: it is out of date, and is analyzed again once it has rested. `unreachable`: its repository did not answer. `failed`: its analysis failed, and is tried again when its code moves, or in a day."
   },
   "why": {
    "type": [
     "string",
     "null"
    ],
    "enum": [
     "moved",
     "upgraded",
     "answers",
     null
    ]
   },
   "says": {
    "type": "string",
    "description": "The same in a sentence."
   }
  },
  "required": [
   "at",
   "found",
   "why",
   "says"
  ]
 },
 "Lookup": {
  "type": "object",
  "properties": {
   "kind": {
    "type": "string",
    "enum": [
     "definition",
     "mentions"
    ]
   },
   "term": {
    "type": "string"
   }
  },
  "required": [
   "kind",
   "term"
  ]
 },
 "MappedPart": {
  "description": "A part of the map as it stands: with what there is to do in it.",
  "type": "object",
  "properties": {
   "open": {
    "type": "number",
    "description": "The open opportunities with a place in it."
   },
   "path": {
    "type": "string",
    "description": "Where it is: a directory, or `directory/*` for what is left of one whose larger folders are parts of their own."
   },
   "package": {
    "type": "string",
    "description": "The package's name, when the part is one."
   },
   "files": {
    "type": "number"
   },
   "lines": {
    "type": "number"
   },
   "languages": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "The languages it is written in, by name, the most used first."
   },
   "folders": {
    "type": "number",
    "description": "The folders in it: with any, it can be mapped by itself."
   },
   "layer": {
    "type": "number",
    "description": "Its place from the top: what imports it stands above. Parts that nothing imports are at 0."
   },
   "outside": {
    "type": "boolean",
    "enum": [
     true
    ],
    "description": "Of a folder's map: a part outside the folder."
   }
  },
  "required": [
   "open",
   "path",
   "files",
   "lines",
   "languages",
   "folders",
   "layer"
  ]
 },
 "MaturityScore": {
  "description": "The score of one dimension of the health index, with what it was computed from. A score is a count of findings folded into a number: it carries no name of a maturity level.",
  "type": "object",
  "properties": {
   "dimension": {
    "type": "string",
    "enum": [
     "architecture",
     "security",
     "reliability",
     "developer_experience",
     "product",
     "data",
     "documentation",
     "ai",
     "operational"
    ],
    "description": "Which dimension this score covers."
   },
   "score": {
    "type": [
     "number",
     "null"
    ],
    "description": "Numeric score (0–100); null when none of the dimension's rules ran: not measured is not 100."
   },
   "rules": {
    "type": "object",
    "properties": {
     "run": {
      "type": "number"
     },
     "total": {
      "type": "number"
     }
    },
    "required": [
     "run",
     "total"
    ],
    "description": "The dimension's rules that ran in the analysis, of its rules."
   },
   "trend": {
    "type": "string",
    "enum": [
     "stable",
     "improving",
     "declining"
    ],
    "description": "Directional trend since last snapshot."
   },
   "evidence": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Evidence supporting this score."
   },
   "recommendations": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "What would raise the score: the open opportunities behind it."
   }
  },
  "required": [
   "dimension",
   "score",
   "rules",
   "trend",
   "evidence",
   "recommendations"
  ]
 },
 "McpAnswer": {
  "description": "What the server says back, in the protocol's own form.",
  "type": "object",
  "properties": {
   "jsonrpc": {
    "type": "string",
    "enum": [
     "2.0"
    ]
   },
   "id": {
    "anyOf": [
     {
      "type": "string"
     },
     {
      "type": "number"
     },
     {
      "type": "null"
     }
    ],
    "description": "Of the message it answers."
   },
   "result": {
    "type": "object",
    "additionalProperties": {},
    "description": "What the method gives; the protocol says what each one does."
   },
   "error": {
    "type": "object",
    "properties": {
     "code": {
      "type": "number"
     },
     "message": {
      "type": "string"
     },
     "data": {}
    },
    "required": [
     "code",
     "message"
    ]
   }
  },
  "required": [
   "jsonrpc"
  ]
 },
 "NotAlive": {
  "description": "A server whose store does not answer.",
  "type": "object",
  "properties": {
   "status": {
    "type": "string",
    "enum": [
     "unavailable"
    ]
   },
   "reason": {
    "type": "string"
   },
   "timestamp": {
    "type": "string"
   },
   "version": {
    "type": "string"
   },
   "commit": {
    "type": [
     "string",
     "null"
    ]
   }
  },
  "required": [
   "status",
   "reason",
   "timestamp",
   "version",
   "commit"
  ]
 },
 "OAuthError": {
  "description": "What went wrong for a program, in the form its library reads (RFC 6749, 5.2).",
  "type": "object",
  "properties": {
   "error": {
    "type": "string",
    "enum": [
     "invalid_request",
     "invalid_grant",
     "invalid_client_metadata",
     "unsupported_grant_type"
    ]
   },
   "error_description": {
    "type": "string"
   }
  },
  "required": [
   "error",
   "error_description"
  ]
 },
 "OpenSession": {
  "description": "A browser or a device signed in to an account.",
  "type": "object",
  "properties": {
   "id": {
    "type": "string"
   },
   "created_at": {
    "type": "string"
   },
   "last_seen_at": {
    "type": "string"
   },
   "expires_at": {
    "type": "string"
   },
   "ip_address": {
    "type": "string"
   },
   "user_agent": {
    "type": "string"
   },
   "method": {
    "type": "string",
    "enum": [
     "link",
     "password",
     "sso",
     "setup",
     "invite",
     "terminal"
    ]
   },
   "provider": {
    "type": [
     "string",
     "null"
    ],
    "description": "The identity provider of an SSO sign-in."
   },
   "current": {
    "type": "boolean",
    "description": "Whether it is the session this was asked with."
   }
  },
  "required": [
   "id",
   "created_at",
   "last_seen_at",
   "expires_at",
   "ip_address",
   "user_agent",
   "method",
   "provider",
   "current"
  ]
 },
 "Opportunity": {
  "type": "object",
  "properties": {
   "id": {
    "type": "string",
    "description": "Globally unique identifier (UUID v4)."
   },
   "title": {
    "type": "string",
    "description": "Human-readable title."
   },
   "type": {
    "type": "string",
    "enum": [
     "risk",
     "opportunity",
     "debt"
    ],
    "description": "Whether this is an opportunity, risk, or debt item."
   },
   "category": {
    "type": "string",
    "enum": [
     "architecture",
     "performance",
     "security",
     "cost",
     "ai_quality",
     "reliability",
     "ux",
     "accessibility",
     "privacy",
     "compliance",
     "developer_experience",
     "product",
     "data",
     "documentation",
     "infrastructure"
    ],
    "description": "High-level category."
   },
   "severity": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info"
    ],
    "description": "Severity / priority."
   },
   "problem": {
    "type": "string",
    "description": "Clear statement of the problem or gap."
   },
   "evidence": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/Evidence"
    },
    "description": "Supporting evidence from collectors and analyzers."
   },
   "recommendation": {
    "type": "string",
    "description": "Actionable recommendation."
   },
   "expected_impact": {
    "$ref": "#/components/schemas/Impact",
    "description": "Quantified expected impact."
   },
   "confidence": {
    "type": "number",
    "description": "Overall confidence in the opportunity (0–1)."
   },
   "effort": {
    "$ref": "#/components/schemas/EffortEstimate",
    "description": "Effort estimation."
   },
   "risk": {
    "$ref": "#/components/schemas/RiskAssessment",
    "description": "Risk assessment for implementing this change."
   },
   "validation": {
    "$ref": "#/components/schemas/ValidationPlan",
    "description": "How to validate success post-implementation."
   },
   "rollback": {
    "$ref": "#/components/schemas/RollbackPlan",
    "description": "How to roll back if things go wrong."
   },
   "reasoning": {
    "$ref": "#/components/schemas/AgentProvenance",
    "description": "Which agents proposed / debated this opportunity."
   },
   "locations": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/SourceLocation"
    }
   },
   "related": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "IDs of related opportunities."
   },
   "status": {
    "type": "string",
    "enum": [
     "proposed",
     "accepted",
     "rejected",
     "in_progress",
     "implemented",
     "validated",
     "archived"
    ],
    "description": "Current lifecycle status."
   },
   "created_at": {
    "type": "string",
    "description": "ISO-8601 creation timestamp."
   },
   "updated_at": {
    "type": "string",
    "description": "ISO-8601 last-update timestamp."
   },
   "severity_total": {
    "type": "number",
    "description": "The severity this opportunity removes: the weight of each problem at its own severity, summed (one problem a location, at the location's severity, or one for a finding whose locations are parts of one problem). The ranking's cost of delay; computed when the opportunity is built."
   },
   "rule_basis": {
    "type": "string",
    "description": "What the rule that found this detects, as the rule stated it when the opportunity was last built (never the text calibrated with a project's decisions). Two analyses compare as before and after only when this is the same in both: a rule that changed in between checked something else."
   },
   "known_as": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "name": {
       "type": "string"
      },
      "address": {
       "type": "string"
      },
      "tag": {
       "type": "string"
      }
     },
     "required": [
      "name"
     ]
    },
    "description": "What the rest of the world calls what its rule finds, the most common name first; an entry of a public catalog (`CWE-89`) with its address there and the tag readers of SARIF know."
   },
   "found_in": {
    "type": "object",
    "additionalProperties": {
     "type": "string"
    },
    "description": "The files this was found in, each with the hash of its content when the opportunity was last built. The next analysis tells from it whether the code at its place changed: one the rule no longer reports is a fix when it did, and only \"no longer detected\" when it did not. Absent on one built before this was recorded."
   },
   "baseline": {
    "type": "object",
    "properties": {
     "critical": {
      "type": "number"
     },
     "high": {
      "type": "number"
     },
     "medium": {
      "type": "number"
     },
     "low": {
      "type": "number"
     },
     "info": {
      "type": "number"
     }
    },
    "required": [
     "critical",
     "high",
     "medium",
     "low",
     "info"
    ],
    "description": "What was there: how many of its places, at each severity or above, the code has not added since it was first found. All of them at a project's first analysis, and whenever nothing shows that the code added one (a rule or a version that sees more, an advisory published on a package the project already had, a history that moved); fewer once some are fixed, and never more by a change to the code. The gate fails on what the places exceed it by. Absent on one kept before this was recorded: all it has was there."
   },
   "added_in": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Where what the code added is: the files that held more of its places than they had, in the analyses that saw the code add to it. Kept while it has more places than were there, so that what fails a gate is shown where it is, and not at the first of hundreds of places that were there."
   },
   "decision_reason": {
    "type": "string",
    "description": "Human- or agent-authored reason for acceptance/rejection."
   },
   "false_positive": {
    "type": "boolean",
    "description": "Set on a rejected opportunity: `true` when the person rejected it because the finding is wrong here (a false positive, which lowers the rule's confidence for this project), `false` when it is real but not worth doing. Every rejection carries it; other statuses never do."
   },
   "assumptions": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Assumptions made during analysis — critical for trust and explainability."
   },
   "tags": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Free-form tags for filtering and grouping."
   },
   "actual_impact": {
    "$ref": "#/components/schemas/Impact",
    "description": "Measured impact after implementation (filled post-validation)."
   },
   "explanation": {
    "$ref": "#/components/schemas/OpportunityExplanation"
   },
   "readings": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/FindingReading"
    },
    "description": "The readings of places whose code says the same since, kept when the explanation they were part of no longer holds (a place more, another number): the next explanation is written with them, and reads the others. None beside an explanation, which has its own."
   },
   "implemented_at": {
    "type": "string",
    "description": "ISO-8601 timestamp of when the change was deployed."
   },
   "validated_at": {
    "type": "string",
    "description": "ISO-8601 timestamp of when validation completed."
   },
   "resolution": {
    "type": "string",
    "enum": [
     "verified",
     "no_longer_detected",
     "suppressed"
    ],
    "description": "How a closed opportunity was closed by re-analysis: `verified` (its rule stopped reporting it after it was accepted, or after the code it was found in changed) or `no_longer_detected` (it stopped being reported with no change to the code it was found in and without having been accepted, or its rule changed between the two analyses) or `suppressed` (every location is suppressed in the repository with a ignore comment or the ignore file). Absent when a person closed it."
   },
   "came_back_at": {
    "type": "string",
    "description": "When an analysis opened it again after it had been closed: found again after it was verified as fixed, or found in more places than when it was rejected as a false positive. Kept until somebody decides on it."
   },
   "before_decision": {
    "type": "object",
    "properties": {
     "at": {
      "type": "string"
     },
     "status": {
      "type": "string",
      "enum": [
       "proposed",
       "accepted",
       "rejected",
       "in_progress",
       "implemented",
       "validated",
       "archived"
      ]
     },
     "decision_reason": {
      "type": "string"
     },
     "false_positive": {
      "type": "boolean"
     },
     "came_back_at": {
      "type": "string"
     },
     "implemented_at": {
      "type": "string"
     }
    },
    "required": [
     "at",
     "status"
    ],
    "description": "What the latest decision replaced and when, so that it can be undone as if it had not been made. Gone with the next analysis, which judges what is decided then, and once it is undone."
   }
  },
  "required": [
   "id",
   "title",
   "type",
   "category",
   "severity",
   "problem",
   "evidence",
   "recommendation",
   "expected_impact",
   "confidence",
   "effort",
   "risk",
   "validation",
   "rollback",
   "reasoning",
   "locations",
   "related",
   "status",
   "created_at",
   "updated_at"
  ]
 },
 "OpportunityCase": {
  "description": "One finding of an opportunity's rule, as a person reads it.",
  "type": "object",
  "properties": {
   "finding_id": {
    "type": "string"
   },
   "statement": {
    "type": "string",
    "description": "What is wrong there, in one statement."
   },
   "severity": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info"
    ]
   },
   "locations": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/PlaceWithCode"
    }
   },
   "evidence": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/Evidence"
    },
    "description": "What it rests on besides the places: the commits a rule counted, a measurement."
   },
   "added": {
    "type": "boolean",
    "enum": [
     true
    ],
    "description": "Among what the code added to the opportunity: it has a place in a file that holds more of it than it did."
   }
  },
  "required": [
   "finding_id",
   "statement",
   "severity",
   "locations",
   "evidence"
  ]
 },
 "OpportunityExplanation": {
  "type": "object",
  "properties": {
   "summary": {
    "type": "string",
    "description": "What is wrong here and why it matters for this project."
   },
   "findings": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/FindingReading"
    },
    "description": "Each location whose code the model was shown, checked: a reading, never a change to the findings."
   },
   "priority": {
    "type": "string",
    "description": "What its priority is made of and whether this project makes it more or less urgent than its rank suggests (no new number)."
   },
   "effort": {
    "type": "string",
    "description": "What the work consists of here and whether the rule's estimate looks low or high for this code (no new number)."
   },
   "steps": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "An ordered fix plan referring to its locations."
   },
   "caveats": {
    "type": "array",
    "items": {
     "type": "string"
    }
   },
   "model": {
    "type": "string"
   },
   "generated_at": {
    "type": "string"
   },
   "input_hash": {
    "type": "string",
    "description": "SHA-256 of everything the model was given (prompt, evidence, code excerpts) but the numbers of the lines. The explanation stands while the same would be sent, and is reused instead of asking again; once it differs it is stale."
   },
   "places": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "The places the model was given, as it was given them (`src/a.ts:12`) and in that order: when the code moves and says the same, what was written of a line is found again at the line it is now."
   }
  },
  "required": [
   "summary",
   "findings",
   "priority",
   "effort",
   "steps",
   "caveats",
   "model",
   "generated_at",
   "input_hash"
  ]
 },
 "OpportunityFixes": {
  "description": "What is said of fixes on an opportunity's page.",
  "type": "object",
  "properties": {
   "refused": {
    "type": [
     "string",
     "null"
    ],
    "description": "Why none can be asked for here; null when one can."
   },
   "refused_of": {
    "type": "object",
    "additionalProperties": {
     "type": "string"
    },
    "description": "Why none is written of one of its cases, by its finding, where one of another can be."
   },
   "asked": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/FixAsked"
    },
    "description": "Those asked for: the last of each finding, the most severe case's first."
   },
   "pull_requests": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/PullRequestsHere"
     },
     {
      "type": "null"
     }
    ],
    "description": "Whether a proven one can be opened for review; null where the project's repository is on no system that can be connected."
   }
  },
  "required": [
   "refused",
   "refused_of",
   "asked",
   "pull_requests"
  ]
 },
 "OpportunityPage": {
  "description": "An opportunity as its page reads it.",
  "type": "object",
  "properties": {
   "ranking": {
    "$ref": "#/components/schemas/Ranking"
   },
   "example": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/RuleExample"
     },
     {
      "type": "null"
     }
    ],
    "description": "What its rule finds and advises, shown in the language of its first place; null when its rule is no more."
   },
   "fix": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/Fix"
     },
     {
      "type": "null"
     }
    ],
    "description": "What hands it to a coding agent; null when it is closed."
   },
   "fixes": {
    "$ref": "#/components/schemas/OpportunityFixes",
    "description": "The fixes the model wrote of its cases and what the rules said of each, and why none can be asked for."
   },
   "issue": {
    "type": [
     "object",
     "null"
    ],
    "properties": {
     "label": {
      "type": "string"
     },
     "system": {
      "type": "string"
     },
     "url": {
      "type": "string"
     },
     "state": {
      "type": "string",
      "enum": [
       "open",
       "closed"
      ]
     },
     "updated_at": {
      "type": "string"
     }
    },
    "required": [
     "label",
     "system",
     "url",
     "state",
     "updated_at"
    ],
    "description": "The issue it is tracked in; null when it is not."
   },
   "steps": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/OpportunityStep"
    },
    "description": "What to do first, where one change is for several findings or a command makes it: the one that takes the most away first, by the severity of its findings summed."
   },
   "cases": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/OpportunityCase"
    },
    "description": "The most severe first; none when the latest analysis found nothing of this rule (a fix, a rule that did not run)."
   },
   "case_count": {
    "type": "number",
    "description": "How many there are in all."
   },
   "code_note": {
    "type": [
     "string",
     "null"
    ],
    "description": "Why some places have no code, when some have none."
   }
  },
  "required": [
   "ranking",
   "example",
   "fix",
   "fixes",
   "issue",
   "steps",
   "cases",
   "case_count",
   "code_note"
  ]
 },
 "OpportunityStep": {
  "description": "One change that settles several findings of an opportunity, or that one command makes.",
  "type": "object",
  "properties": {
   "says": {
    "type": "string",
    "description": "What to do, in a sentence or two."
   },
   "run": {
    "type": [
     "object",
     "null"
    ],
    "properties": {
     "command": {
      "type": "string"
     },
     "dir": {
      "type": "string"
     }
    },
    "required": [
     "command",
     "dir"
    ],
    "description": "The command that does it, and the directory of the project to run it in ('' for its own); null when it is done by hand."
   },
   "about": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "What it changes, by name: the packages."
   },
   "finding_count": {
    "type": "number",
    "description": "How many of the opportunity's findings it is for."
   },
   "severity": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info"
    ],
    "description": "As severe as the most severe of them."
   }
  },
  "required": [
   "says",
   "run",
   "about",
   "finding_count",
   "severity"
  ]
 },
 "OwnedApiKey": {
  "description": "A key as a list shows it, its owner named: never the key itself.",
  "type": "object",
  "properties": {
   "owner": {
    "type": [
     "string",
     "null"
    ]
   },
   "id": {
    "type": "string",
    "description": "Unique identifier for this key entry."
   },
   "name": {
    "type": "string",
    "description": "Human-readable name / description."
   },
   "userId": {
    "type": "string",
    "description": "The user who owns this key."
   },
   "role": {
    "type": "string",
    "enum": [
     "admin",
     "analyst",
     "viewer"
    ],
    "description": "Role granted when authenticating with this key."
   },
   "createdAt": {
    "type": "string",
    "description": "ISO-8601 timestamp of when the key was created."
   },
   "lastUsedAt": {
    "type": [
     "string",
     "null"
    ],
    "description": "ISO-8601 timestamp of the most recent successful validation."
   },
   "expiresAt": {
    "type": [
     "string",
     "null"
    ],
    "description": "Optional ISO-8601 expiry timestamp. `null` means no expiry."
   }
  },
  "required": [
   "owner",
   "id",
   "name",
   "userId",
   "role",
   "createdAt",
   "lastUsedAt",
   "expiresAt"
  ]
 },
 "Part": {
  "description": "One part of a system.",
  "type": "object",
  "properties": {
   "path": {
    "type": "string",
    "description": "Where it is: a directory, or `directory/*` for what is left of one whose larger folders are parts of their own."
   },
   "package": {
    "type": "string",
    "description": "The package's name, when the part is one."
   },
   "files": {
    "type": "number"
   },
   "lines": {
    "type": "number"
   },
   "languages": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "The languages it is written in, by name, the most used first."
   },
   "folders": {
    "type": "number",
    "description": "The folders in it: with any, it can be mapped by itself."
   },
   "layer": {
    "type": "number",
    "description": "Its place from the top: what imports it stands above. Parts that nothing imports are at 0."
   },
   "outside": {
    "type": "boolean",
    "enum": [
     true
    ],
    "description": "Of a folder's map: a part outside the folder."
   }
  },
  "required": [
   "path",
   "files",
   "lines",
   "languages",
   "folders",
   "layer"
  ]
 },
 "PartUse": {
  "description": "One part importing another.",
  "type": "object",
  "properties": {
   "from": {
    "type": "string"
   },
   "to": {
    "type": "string"
   },
   "files": {
    "type": "number",
    "description": "How many of its files do."
   },
   "by": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "file": {
       "type": "string"
      },
      "imports": {
       "type": "string"
      }
     },
     "required": [
      "file",
      "imports"
     ]
    },
    "description": "Those files, the first ten by name, each with what it imports there: a file, or a package."
   },
   "against": {
    "type": "boolean",
    "enum": [
     true
    ],
    "description": "It goes against the order the other imports give, and closes a circle."
   }
  },
  "required": [
   "from",
   "to",
   "files",
   "by"
  ]
 },
 "Place": {
  "description": "Something in a system: a repository, a Jira project, a Linear team.",
  "type": "object",
  "properties": {
   "system": {
    "type": "string",
    "enum": [
     "github",
     "gitlab",
     "bitbucket",
     "azure",
     "jira",
     "linear"
    ]
   },
   "host": {
    "type": "string"
   },
   "at": {
    "type": "string",
    "description": "What the system calls it: `owner/name`, `SHOP`, an id."
   },
   "name": {
    "type": "string",
    "description": "What people call it."
   }
  },
  "required": [
   "system",
   "host",
   "at",
   "name"
  ]
 },
 "PlaceBeside": {
  "type": "object",
  "properties": {
   "says": {
    "type": "string"
   },
   "file": {
    "type": "string"
   },
   "start_line": {
    "type": "number"
   },
   "end_line": {
    "type": "number"
   }
  },
  "required": [
   "says",
   "file",
   "start_line"
  ]
 },
 "PlaceWithCode": {
  "description": "A place with the code kept for it, its address on the repository's host and what it is about, each when there is one.",
  "type": "object",
  "properties": {
   "commit": {
    "type": "string"
   },
   "severity": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info"
    ],
    "description": "How severe it is there, when that is not what it is listed under says: of three shell commands in a file, the one request data reaches. A place without it is as severe as its finding, or as the opportunity that lists it."
   },
   "file": {
    "type": "string",
    "description": "File path (relative to repository root)."
   },
   "start_line": {
    "type": "number"
   },
   "end_line": {
    "type": "number"
   },
   "start_column": {
    "type": "number"
   },
   "end_column": {
    "type": "number"
   },
   "repository": {
    "type": "string"
   },
   "way": {
    "type": "array",
    "items": {
     "allOf": [
      {
       "$ref": "#/components/schemas/WayStep"
      },
      {
       "type": "object",
       "properties": {
        "text": {
         "type": "string"
        },
        "url": {
         "type": "string"
        }
       }
      }
     ]
    },
    "description": "How it is reached, each step with the line it is on and its address on the host, each when there is one."
   },
   "beside": {
    "allOf": [
     {
      "$ref": "#/components/schemas/PlaceBeside"
     },
     {
      "type": "object",
      "properties": {
       "code": {
        "$ref": "#/components/schemas/CodeExcerpt"
       },
       "url": {
        "type": "string"
       }
      }
     }
    ],
    "description": "The place to read beside it, with the code there and its address on the host, each when there is one."
   },
   "code": {
    "$ref": "#/components/schemas/CodeExcerpt"
   },
   "url": {
    "type": "string"
   },
   "about": {
    "anyOf": [
     {
      "type": "object",
      "properties": {
       "kind": {
        "type": "string",
        "enum": [
         "file"
        ]
       },
       "lines": {
        "type": "number"
       }
      },
      "required": [
       "kind",
       "lines"
      ]
     },
     {
      "type": "object",
      "properties": {
       "kind": {
        "anyOf": [
         {
          "type": "string",
          "enum": [
           "missing"
          ]
         },
         {
          "type": "string",
          "enum": [
           "project"
          ]
         }
        ]
       }
      },
      "required": [
       "kind"
      ]
     }
    ]
   },
   "marks": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/Lines"
    },
    "description": "The lines pointed at, when they are not one stretch: places of a result that stand together are shown as one."
   },
   "places": {
    "type": "number",
    "description": "How many places of the result this one shows, when more than one."
   }
  },
  "required": [
   "file"
  ]
 },
 "ProductionAlert": {
  "type": "object",
  "properties": {
   "name": {
    "type": "string"
   },
   "firing": {
    "type": "boolean"
   },
   "series": {
    "type": "string",
    "description": "The series it was read from."
   }
  },
  "required": [
   "name",
   "firing",
   "series"
  ]
 },
 "ProductionRunSummary": {
  "description": "What a run records about the production read it used.",
  "type": "object",
  "properties": {
   "ok": {
    "type": "boolean"
   },
   "read_at": {
    "type": "string"
   },
   "source": {
    "type": "string"
   },
   "error": {
    "type": "string"
   },
   "series_count": {
    "type": "number"
   },
   "alerts_firing": {
    "type": "array",
    "items": {
     "type": "string"
    }
   },
   "ai_spend_usd_24h": {
    "type": "number"
   }
  },
  "required": [
   "ok",
   "read_at",
   "source",
   "series_count",
   "alerts_firing"
  ]
 },
 "ProductionSignals": {
  "description": "What a read of a project's production metrics found. `source` names the endpoint without credentials or query; `series` keeps at most `MAX_KEPT_SERIES` of what was read, sorted by key.",
  "type": "object",
  "properties": {
   "source": {
    "type": "string"
   },
   "read_at": {
    "type": "string"
   },
   "ok": {
    "type": "boolean"
   },
   "error": {
    "type": "string",
    "description": "Why the read failed (ok = false), in words a person can act on."
   },
   "http_status": {
    "type": "number"
   },
   "duration_ms": {
    "type": "number"
   },
   "series_count": {
    "type": "number"
   },
   "unparsed_lines": {
    "type": "number"
   },
   "alerts": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/ProductionAlert"
    }
   },
   "ai_spend": {
    "type": "object",
    "properties": {
     "usd": {
      "type": "number"
     },
     "window": {
      "type": "string",
      "enum": [
       "24h"
      ]
     },
     "series": {
      "type": "array",
      "items": {
       "type": "string"
      }
     }
    },
    "required": [
     "usd",
     "window",
     "series"
    ],
    "description": "AI spend measured by the service itself over the last 24 hours."
   },
   "series": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "key": {
       "type": "string"
      },
      "value": {
       "type": "number"
      }
     },
     "required": [
      "key",
      "value"
     ]
    }
   },
   "series_truncated": {
    "type": "boolean"
   }
  },
  "required": [
   "source",
   "read_at",
   "ok",
   "duration_ms",
   "series_count",
   "unparsed_lines",
   "alerts",
   "series",
   "series_truncated"
  ]
 },
 "ProductionSourceInfo": {
  "type": "object",
  "properties": {
   "url": {
    "type": "string"
   },
   "has_token": {
    "type": "boolean"
   },
   "created_at": {
    "type": "string"
   },
   "created_by": {
    "type": "string"
   },
   "updated_at": {
    "type": "string"
   },
   "updated_by": {
    "type": "string"
   }
  },
  "required": [
   "url",
   "has_token",
   "created_at",
   "created_by",
   "updated_at",
   "updated_by"
  ]
 },
 "ProjectAnalysisStatus": {
  "description": "A project's analysis status as every route gives it: its own phase, progress and error, and its place among the server's.",
  "type": "object",
  "properties": {
   "project_id": {
    "type": [
     "string",
     "null"
    ]
   },
   "waiting": {
    "type": [
     "object",
     "null"
    ],
    "properties": {
     "ahead": {
      "type": "number"
     }
    },
    "required": [
     "ahead"
    ],
    "description": "While an analysis of it waits for its turn: how many run before it."
   },
   "running": {
    "type": [
     "object",
     "null"
    ],
    "properties": {
     "projectId": {
      "type": "string"
     },
     "name": {
      "type": "string"
     },
     "trigger": {
      "type": "string",
      "enum": [
       "manual",
       "schedule",
       "push",
       "current"
      ]
     }
    },
    "required": [
     "projectId",
     "name",
     "trigger"
    ],
    "description": "What the server analyzes now, whichever project that is of."
   },
   "queued": {
    "type": "number",
    "description": "How many analyses the server has queued, of any project."
   },
   "phase": {
    "type": "string",
    "enum": [
     "reasoning",
     "error",
     "idle",
     "collecting",
     "parsing",
     "analyzing",
     "complete"
    ],
    "description": "Current pipeline phase."
   },
   "progress": {
    "type": "number",
    "description": "Progress percentage (0–100)."
   },
   "message": {
    "type": "string",
    "description": "Human-readable status message."
   },
   "startedAt": {
    "type": [
     "string",
     "null"
    ],
    "description": "ISO-8601 timestamp of when analysis started."
   },
   "completedAt": {
    "type": [
     "string",
     "null"
    ],
    "description": "ISO-8601 timestamp of when analysis completed."
   },
   "error": {
    "type": [
     "string",
     "null"
    ],
    "description": "Error message, if phase is 'error'."
   }
  },
  "required": [
   "project_id",
   "waiting",
   "running",
   "queued",
   "phase",
   "progress",
   "message",
   "startedAt",
   "completedAt",
   "error"
  ]
 },
 "ProjectConnected": {
  "description": "A project, its repository where that can be connected, and what is turned on for it there.",
  "type": "object",
  "properties": {
   "project_id": {
    "type": "string"
   },
   "project": {
    "type": "string"
   },
   "slug": {
    "type": "string"
   },
   "repository": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/Place"
     },
     {
      "type": "null"
     }
    ],
    "description": "Its repository, in a system that can be connected; null for one that is in none."
   },
   "address": {
    "type": "string",
    "description": "Its address, as the project has it."
   },
   "issues": {
    "$ref": "#/components/schemas/IssuesOfProject"
   },
   "pull_requests": {
    "$ref": "#/components/schemas/UseOfProject",
    "description": "Whether analysts can open a proven fix for review."
   }
  },
  "required": [
   "project_id",
   "project",
   "slug",
   "repository",
   "address",
   "issues",
   "pull_requests"
  ]
 },
 "ProjectStanding": {
  "description": "Where a project stands: its gate's verdict and what its inbox asks, counted.",
  "type": "object",
  "properties": {
   "gate": {
    "type": "object",
    "properties": {
     "verdict": {
      "type": "string",
      "enum": [
       "pass",
       "fail"
      ]
     },
     "summary": {
      "type": "string"
     },
     "not_judged": {
      "type": "array",
      "items": {
       "type": "string"
      }
     }
    },
    "required": [
     "verdict",
     "summary",
     "not_judged"
    ]
   },
   "asks": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "key": {
       "type": "string",
       "enum": [
        "verified",
        "came_back",
        "fails_gate",
        "to_decide",
        "to_fix",
        "to_verify",
        "to_wait",
        "to_know",
        "gone"
       ]
      },
      "title": {
       "type": "string"
      },
      "count": {
       "type": "number"
      }
     },
     "required": [
      "key",
      "title",
      "count"
     ]
    },
    "description": "The sections of the inbox that ask something, in order, with how many opportunities each holds."
   },
   "asked": {
    "type": "string",
    "description": "That in words: `2 came back, 5 to decide`; `nothing to do`. Before it, why the gate fails beyond the opportunities."
   },
   "summary": {
    "type": "string",
    "description": "The verdict and that, in the one line every list of projects says: `Fails the gate: 2 came back, 5 to decide`."
   },
   "open": {
    "type": "number",
    "description": "How many opportunities ask something."
   },
   "next": {
    "type": [
     "object",
     "null"
    ],
    "properties": {
     "id": {
      "type": "string"
     },
     "title": {
      "type": "string"
     },
     "severity": {
      "type": "string",
      "enum": [
       "critical",
       "high",
       "medium",
       "low",
       "info"
      ]
     },
     "action": {
      "type": [
       "string",
       "null"
      ],
      "enum": [
       "fix",
       "analyze",
       "decide",
       null
      ]
     }
    },
    "required": [
     "id",
     "title",
     "severity",
     "action"
    ],
    "description": "The one thing to do next; null when nothing is asked."
   }
  },
  "required": [
   "gate",
   "asks",
   "asked",
   "summary",
   "open",
   "next"
  ]
 },
 "ProjectTurned": {
  "description": "A project as it is once something was turned on or off for it.",
  "type": "object",
  "properties": {
   "changed": {
    "type": "number",
    "description": "Issues brought up to date by it."
   },
   "error": {
    "type": [
     "string",
     "null"
    ],
    "description": "What stopped that; null when nothing did."
   },
   "project_id": {
    "type": "string"
   },
   "project": {
    "type": "string"
   },
   "slug": {
    "type": "string"
   },
   "repository": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/Place"
     },
     {
      "type": "null"
     }
    ],
    "description": "Its repository, in a system that can be connected; null for one that is in none."
   },
   "address": {
    "type": "string",
    "description": "Its address, as the project has it."
   },
   "issues": {
    "$ref": "#/components/schemas/IssuesOfProject"
   },
   "pull_requests": {
    "$ref": "#/components/schemas/UseOfProject",
    "description": "Whether analysts can open a proven fix for review."
   }
  },
  "required": [
   "changed",
   "error",
   "project_id",
   "project",
   "slug",
   "repository",
   "address",
   "issues",
   "pull_requests"
  ]
 },
 "PublicUser": {
  "description": "Public-safe user type that excludes password fields.",
  "type": "object",
  "properties": {
   "id": {
    "type": "string"
   },
   "username": {
    "type": "string"
   },
   "email": {
    "type": "string"
   },
   "role": {
    "type": "string",
    "enum": [
     "admin",
     "analyst",
     "viewer"
    ]
   },
   "displayName": {
    "type": "string"
   },
   "createdAt": {
    "type": "string"
   },
   "updatedAt": {
    "type": "string"
   },
   "authMethod": {
    "type": "string",
    "enum": [
     "local",
     "sso"
    ]
   },
   "ssoProvider": {
    "type": "string"
   },
   "status": {
    "type": "string",
    "enum": [
     "disabled",
     "active"
    ]
   }
  },
  "required": [
   "id",
   "username",
   "email",
   "role",
   "displayName",
   "createdAt",
   "updatedAt",
   "authMethod",
   "status"
  ]
 },
 "PublicWebhook": {
  "description": "A webhook as the API returns it: never its secret, nor what would let anyone post to its address.",
  "type": "object",
  "properties": {
   "id": {
    "type": "string",
    "description": "Unique webhook ID."
   },
   "format": {
    "type": "string",
    "enum": [
     "json",
     "slack",
     "teams",
     "google_chat",
     "discord"
    ],
    "description": "The form of what it is sent: the event as JSON, or a message as a chat service takes it."
   },
   "address": {
    "type": "string",
    "description": "The address as it is shown: what would let anyone post there is left out."
   },
   "created_at": {
    "type": "string",
    "description": "ISO timestamp of creation."
   },
   "active": {
    "type": "boolean",
    "description": "false while its deliveries are paused."
   },
   "delivery_count": {
    "type": "number",
    "description": "Total delivery count."
   },
   "failure_count": {
    "type": "number",
    "description": "Count of failed deliveries."
   },
   "last_delivery": {
    "type": [
     "object",
     "null"
    ],
    "properties": {
     "at": {
      "type": "string"
     },
     "event": {
      "type": "string",
      "enum": [
       "analysis.complete",
       "analysis.failed",
       "opportunity.created",
       "outcome.grown",
       "outcome.regressed",
       "outcome.validated",
       "opportunity.updated",
       "report.generated",
       "test"
      ]
     },
     "status": {
      "type": "string",
      "enum": [
       "success",
       "failure"
      ]
     },
     "error": {
      "type": "string"
     }
    },
    "required": [
     "at",
     "event",
     "status"
    ],
    "description": "How the latest delivery went; null before the first."
   },
   "events": {
    "type": "array",
    "items": {
     "type": "string",
     "enum": [
      "analysis.complete",
      "analysis.failed",
      "opportunity.created",
      "outcome.grown",
      "outcome.regressed",
      "outcome.validated",
      "opportunity.updated",
      "report.generated"
     ]
    }
   },
   "min_severity": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info"
    ]
   },
   "signed": {
    "type": "boolean",
    "description": "Whether its deliveries are signed."
   },
   "projects": {
    "type": [
     "array",
     "null"
    ],
    "items": {
     "$ref": "#/components/schemas/About"
    },
    "description": "The projects it is about; null for every one."
   },
   "sends": {
    "type": "string",
    "description": "What it is sent, in a sentence."
   }
  },
  "required": [
   "id",
   "format",
   "address",
   "created_at",
   "active",
   "delivery_count",
   "failure_count",
   "last_delivery",
   "events",
   "min_severity",
   "signed",
   "projects",
   "sends"
  ]
 },
 "PullRequest": {
  "description": "One that was opened, as it is kept and read.",
  "type": "object",
  "properties": {
   "label": {
    "type": "string",
    "description": "What people call it there: `#12`, `!12`."
   },
   "url": {
    "type": "string"
   },
   "branch": {
    "type": "string",
    "description": "The branch it is on, and the one it asks to go into."
   },
   "into": {
    "type": "string"
   },
   "opened_by": {
    "type": [
     "string",
     "null"
    ]
   },
   "opened_at": {
    "type": "string"
   }
  },
  "required": [
   "label",
   "url",
   "branch",
   "into",
   "opened_by",
   "opened_at"
  ]
 },
 "PullRequestsHere": {
  "description": "Whether a proven fix of an opportunity can be opened for review, where, and what that system calls it.",
  "type": "object",
  "properties": {
   "repository": {
    "type": "string",
    "description": "`owner/name`."
   },
   "calls": {
    "type": "string",
    "enum": [
     "pull request",
     "merge request"
    ]
   },
   "refused": {
    "type": [
     "string",
     "null"
    ],
    "description": "Why not; null when it can."
   },
   "code": {
    "type": [
     "string",
     "null"
    ],
    "enum": [
     "PULL_REQUESTS_OFF",
     "CLOSED",
     null
    ],
    "description": "`PULL_REQUESTS_OFF` where an admin has not allowed it, `CLOSED` for a closed opportunity."
   }
  },
  "required": [
   "repository",
   "calls",
   "refused",
   "code"
  ]
 },
 "PushDelivery": {
  "type": "object",
  "properties": {
   "id": {
    "type": "string"
   },
   "at": {
    "type": "string"
   },
   "host": {
    "type": "string",
    "enum": [
     "github",
     "gitlab",
     "bitbucket",
     "azure",
     "gitea"
    ],
    "description": "The host that told of it, by its id; none on what was kept before there was more than GitHub."
   },
   "event": {
    "type": "string"
   },
   "repository": {
    "type": [
     "string",
     "null"
    ]
   },
   "ref": {
    "type": [
     "string",
     "null"
    ]
   },
   "result": {
    "type": "string",
    "enum": [
     "rejected",
     "queued",
     "analyzed",
     "already_queued",
     "ignored",
     "failed"
    ]
   },
   "message": {
    "type": "string"
   },
   "projects": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "id": {
       "type": "string"
      },
      "name": {
       "type": "string"
      }
     },
     "required": [
      "id",
      "name"
     ]
    },
    "description": "The projects this delivery queued (or would have, when already waiting)."
   },
   "instance": {
    "type": "string",
    "description": "The server process that runs it (instance.ts): a restart closes it only once that process has stopped."
   }
  },
  "required": [
   "id",
   "at",
   "event",
   "repository",
   "ref",
   "result",
   "message",
   "projects"
  ]
 },
 "PushHookView": {
  "description": "Re-analysis on push as every route gives it.",
  "type": "object",
  "properties": {
   "path": {
    "type": "string"
   },
   "url": {
    "type": [
     "string",
     "null"
    ],
    "description": "Where deliveries go; null while this server's public address is not set."
   },
   "hosts": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/PushHostToTell"
    }
   },
   "configured": {
    "type": "boolean"
   },
   "createdAt": {
    "type": [
     "string",
     "null"
    ]
   },
   "createdBy": {
    "type": [
     "string",
     "null"
    ]
   }
  },
  "required": [
   "path",
   "url",
   "hosts",
   "configured",
   "createdAt",
   "createdBy"
  ]
 },
 "PushHostToTell": {
  "description": "What to enter in a git host for it to tell this server of a push.",
  "type": "object",
  "properties": {
   "id": {
    "type": "string",
    "enum": [
     "github",
     "gitlab",
     "bitbucket",
     "azure",
     "gitea"
    ]
   },
   "name": {
    "type": "string"
   },
   "where": {
    "type": "string",
    "description": "Where in it, as its own pages call it."
   },
   "enters": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "field": {
       "type": "string"
      },
      "value": {
       "type": "string"
      }
     },
     "required": [
      "field",
      "value"
     ]
    },
    "description": "Each field with what goes in it: `{url}` is this server's address, `{secret}` the secret."
   },
   "projects": {
    "type": "number",
    "description": "How many projects here are on it, by their addresses."
   }
  },
  "required": [
   "id",
   "name",
   "where",
   "enters",
   "projects"
  ]
 },
 "QuantifiedImpact": {
  "type": "object",
  "properties": {
   "status": {
    "type": "string",
    "enum": [
     "quantified"
    ]
   },
   "metric": {
    "type": "string",
    "description": "What was computed (e.g. the cost of an endpoint's model calls)."
   },
   "unit": {
    "type": "string"
   },
   "low": {
    "type": "number"
   },
   "high": {
    "type": "number"
   },
   "formula": {
    "type": "string",
    "description": "How the numbers were computed from the evidence."
   },
   "assumptions": {
    "type": "array",
    "items": {
     "type": "string"
    }
   },
   "evidence_ids": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Evidence IDs the inputs came from."
   },
   "period": {
    "type": "string",
    "description": "What the numbers are over (e.g. a month)."
   }
  },
  "required": [
   "status",
   "metric",
   "unit",
   "low",
   "high",
   "formula",
   "assumptions",
   "evidence_ids"
  ]
 },
 "QuestionMessage": {
  "type": "object",
  "properties": {
   "id": {
    "type": "string"
   },
   "by": {
    "type": "string",
    "enum": [
     "person"
    ]
   },
   "text": {
    "type": "string"
   },
   "at": {
    "type": "string"
   },
   "page": {
    "type": [
     "string",
     "null"
    ],
    "description": "The page it was asked from."
   }
  },
  "required": [
   "id",
   "by",
   "text",
   "at",
   "page"
  ]
 },
 "RankedOpportunity": {
  "description": "An opportunity and where it ranks among the project's open ones.",
  "allOf": [
   {
    "$ref": "#/components/schemas/Opportunity"
   },
   {
    "type": "object",
    "properties": {
     "ranking": {
      "$ref": "#/components/schemas/Ranking"
     }
    },
    "required": [
     "ranking"
    ]
   }
  ]
 },
 "Ranking": {
  "description": "Where an opportunity ranks and why: its rank among the open ones (none when closed) and its priority's inputs.",
  "type": "object",
  "properties": {
   "rank": {
    "type": [
     "number",
     "null"
    ],
    "description": "1 for the highest priority open opportunity; null for a closed one."
   },
   "of": {
    "type": "number",
    "description": "How many opportunities are open."
   },
   "formula": {
    "type": "string",
    "description": "`priorityFormula`: the one sentence every surface shows the priority in."
   },
   "severity_total": {
    "type": "number",
    "description": "`severityTotal`: the severity weights of the problems it removes, summed."
   },
   "confidence": {
    "type": "number",
    "description": "Detection confidence, 0–1."
   },
   "occurrences": {
    "type": "number",
    "description": "Its locations (at least 1)."
   },
   "effort_hours": {
    "type": "number",
    "description": "Effort in hours, floored at one hour."
   },
   "priority": {
    "type": "number",
    "description": "`priority`, to two decimals (0 when closed)."
   }
  },
  "required": [
   "rank",
   "of",
   "formula",
   "severity_total",
   "confidence",
   "occurrences",
   "effort_hours",
   "priority"
  ]
 },
 "Relationship": {
  "type": "object",
  "properties": {
   "id": {
    "type": "string",
    "description": "Globally unique identifier (UUID v4)."
   },
   "type": {
    "type": "string",
    "enum": [
     "reviews",
     "imports",
     "exports",
     "calls",
     "contains",
     "implements",
     "extends",
     "overrides",
     "references",
     "instantiates",
     "uses_model",
     "uses_tool",
     "has_prompt",
     "invokes_agent",
     "retrieves_from",
     "embeds_with",
     "evaluates_with",
     "queries_table",
     "writes_to",
     "reads_from",
     "migrates",
     "depends_on",
     "deploys_to",
     "routes_to",
     "caches",
     "load_balances",
     "scales_with",
     "owns",
     "maintains",
     "triggers",
     "produces",
     "consumes",
     "transforms",
     "monitors",
     "alerts_on",
     "supersedes",
     "conflicts_with",
     "enables",
     "blocks",
     "tests",
     "validates",
     "authenticates",
     "rate_limits"
    ],
    "description": "Semantic type of this relationship."
   },
   "source_id": {
    "type": "string",
    "description": "UUID of the source (origin) entity."
   },
   "target_id": {
    "type": "string",
    "description": "UUID of the target (destination) entity."
   },
   "properties": {
    "type": "object",
    "additionalProperties": {},
    "description": "Arbitrary key-value properties."
   },
   "confidence": {
    "type": "number",
    "description": "Confidence score between 0 (no confidence) and 1 (certain)."
   },
   "source": {
    "type": "string",
    "description": "Identifier of the collector/analyzer that produced this relationship."
   },
   "created_at": {
    "type": "string",
    "description": "ISO-8601 creation timestamp."
   },
   "updated_at": {
    "type": "string",
    "description": "ISO-8601 last-update timestamp."
   }
  },
  "required": [
   "id",
   "type",
   "source_id",
   "target_id",
   "properties",
   "confidence",
   "source",
   "created_at",
   "updated_at"
  ]
 },
 "ReportFile": {
  "type": "object",
  "properties": {
   "format": {
    "type": "string",
    "enum": [
     "json",
     "markdown",
     "html",
     "sarif"
    ]
   },
   "sizeBytes": {
    "type": "number"
   },
   "downloadUrl": {
    "type": "string"
   }
  },
  "required": [
   "format",
   "sizeBytes",
   "downloadUrl"
  ]
 },
 "ReportRun": {
  "type": "object",
  "properties": {
   "id": {
    "type": "string"
   },
   "scheduleId": {
    "type": "string"
   },
   "project": {
    "type": "object",
    "properties": {
     "id": {
      "type": "string"
     },
     "name": {
      "type": "string"
     }
    },
    "required": [
     "id",
     "name"
    ],
    "description": "The project reported on, as it was named when the run started."
   },
   "reanalyzed": {
    "type": "boolean",
    "description": "Whether this run re-analyzed the project first."
   },
   "status": {
    "type": "string",
    "enum": [
     "completed",
     "failed",
     "generating"
    ]
   },
   "format": {
    "type": "string",
    "enum": [
     "json",
     "markdown",
     "html",
     "sarif"
    ],
    "description": "First requested format (kept for list views); every file is in `files`."
   },
   "files": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/ReportFile"
    }
   },
   "opportunityCount": {
    "type": "number"
   },
   "startedAt": {
    "type": "string"
   },
   "completedAt": {
    "type": [
     "string",
     "null"
    ]
   },
   "durationMs": {
    "type": "number"
   },
   "sizeBytes": {
    "type": "number"
   },
   "error": {
    "type": [
     "string",
     "null"
    ]
   },
   "instance": {
    "type": "string",
    "description": "The server process that runs it (instance.ts): a restart closes it only once that process has stopped."
   }
  },
  "required": [
   "id",
   "scheduleId",
   "project",
   "reanalyzed",
   "status",
   "format",
   "files",
   "opportunityCount",
   "startedAt",
   "completedAt",
   "durationMs",
   "sizeBytes",
   "error"
  ]
 },
 "RiskAssessment": {
  "type": "object",
  "properties": {
   "level": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "negligible"
    ],
    "description": "Overall risk level."
   },
   "description": {
    "type": "string",
    "description": "Narrative description of the risk."
   },
   "mitigations": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Concrete mitigation steps."
   },
   "cost_of_inaction": {
    "type": "string",
    "description": "Estimated cost or consequence of taking no action (the \"interest rate\" of inaction)."
   }
  },
  "required": [
   "level",
   "description",
   "mitigations"
  ]
 },
 "RollbackPlan": {
  "type": "object",
  "properties": {
   "strategy": {
    "type": "string",
    "enum": [
     "automatic",
     "manual",
     "feature_flag",
     "blue_green",
     "canary"
    ],
    "description": "Deployment/rollback strategy."
   },
   "steps": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Ordered rollback steps."
   },
   "estimated_duration": {
    "type": "string",
    "description": "Estimated time to complete rollback."
   },
   "data_impact": {
    "type": "string",
    "description": "Description of potential data-level side-effects."
   }
  },
  "required": [
   "strategy",
   "steps"
  ]
 },
 "RuleExample": {
  "description": "What a rule finds, and the same project done as it advises: checked by the rule itself (evaluation/examples, scripts/examples.mjs), so what a person is shown is what the product does.",
  "type": "object",
  "properties": {
   "language": {
    "type": "string",
    "description": "What it is written in, as a person says it: `TypeScript`, `Dockerfile`."
   },
   "files": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "file": {
       "type": "string"
      },
      "change": {
       "type": "string"
      }
     },
     "required": [
      "file",
      "change"
     ]
    },
    "description": "Each file, whole, as the change is from what the rule finds to what it advises: a line of a diff each (`-` as found, `+` as advised, a space for what stays)."
   },
   "history": {
    "type": "string",
    "description": "What the git history says, for a rule that reads it: who, how many commits, of what."
   },
   "later": {
    "type": "string",
    "description": "What the history says once it is settled, where that takes time."
   }
  },
  "required": [
   "language",
   "files"
  ]
 },
 "RuleFound": {
  "description": "A rule that found something: what it is called, and how many findings and places it has.",
  "type": "object",
  "properties": {
   "rule": {
    "type": "string"
   },
   "title": {
    "type": "string"
   },
   "findings": {
    "type": "number"
   },
   "places": {
    "type": "number"
   }
  },
  "required": [
   "rule",
   "title",
   "findings",
   "places"
  ]
 },
 "RuleInFull": {
  "description": "A rule in full: what the list says of it, and what it finds and advises, shown.",
  "type": "object",
  "properties": {
   "id": {
    "type": "string"
   },
   "analyzer": {
    "type": "string"
   },
   "analyzer_name": {
    "type": "string"
   },
   "title": {
    "type": "string"
   },
   "known_as": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/KnownName"
    }
   },
   "category": {
    "type": "string",
    "enum": [
     "architecture",
     "performance",
     "security",
     "cost",
     "ai_quality",
     "reliability",
     "ux",
     "accessibility",
     "privacy",
     "compliance",
     "developer_experience",
     "product",
     "data",
     "documentation",
     "infrastructure"
    ]
   },
   "severity": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info"
    ]
   },
   "precision": {
    "type": "number"
   },
   "stated_precision": {
    "type": "number"
   },
   "judged": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/Judged"
     },
     {
      "type": "null"
     }
    ]
   },
   "basis": {
    "type": "string"
   },
   "rationale": {
    "type": "string"
   },
   "fix": {
    "type": "string"
   },
   "check_yourself": {
    "type": [
     "string",
     "null"
    ]
   },
   "effort": {
    "type": "object",
    "properties": {
     "baseHours": {
      "type": "number"
     },
     "perOccurrenceHours": {
      "type": "number"
     }
    },
    "required": [
     "baseHours",
     "perOccurrenceHours"
    ]
   },
   "quantifiable_with": {
    "type": "array",
    "items": {
     "type": "string"
    }
   },
   "languages": {
    "type": [
     "array",
     "null"
    ],
    "items": {
     "type": "string"
    }
   },
   "when_asked": {
    "type": "boolean"
   },
   "enabled": {
    "type": "boolean"
   },
   "found": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/FoundInProject"
    }
   },
   "examples": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/RuleExample"
    }
   }
  },
  "required": [
   "id",
   "analyzer",
   "analyzer_name",
   "title",
   "known_as",
   "category",
   "severity",
   "precision",
   "stated_precision",
   "judged",
   "basis",
   "rationale",
   "fix",
   "check_yourself",
   "effort",
   "quantifiable_with",
   "languages",
   "when_asked",
   "enabled",
   "found",
   "examples"
  ]
 },
 "RuleNeed": {
  "description": "A rule, what it needs that the analysis did not have (or had in part), and why.",
  "type": "object",
  "properties": {
   "rule_id": {
    "type": "string"
   },
   "need_id": {
    "type": "string"
   },
   "reason": {
    "type": "string"
   }
  },
  "required": [
   "rule_id",
   "need_id",
   "reason"
  ]
 },
 "RuleNotAsked": {
  "description": "A rule that was no part of an analysis: it reads evidence the analysis did not ask for.",
  "type": "object",
  "properties": {
   "ruleId": {
    "type": "string"
   },
   "needId": {
    "type": "string"
   },
   "reason": {
    "type": "string"
   }
  },
  "required": [
   "ruleId",
   "needId",
   "reason"
  ]
 },
 "RuleNotAssessed": {
  "description": "Files one rule could not judge in an analysis, and why.",
  "type": "object",
  "properties": {
   "ruleId": {
    "type": "string"
   },
   "files": {
    "type": "array",
    "items": {
     "type": "string"
    }
   },
   "reason": {
    "type": "string"
   }
  },
  "required": [
   "ruleId",
   "files",
   "reason"
  ]
 },
 "RunChanges": {
  "type": "object",
  "properties": {
   "validated": {
    "type": "number",
    "description": "Tracked opportunities whose findings are gone: fixes verified by this run."
   },
   "progress": {
    "type": "number",
    "description": "Opportunities with fewer findings than before: tracked, or the code of every file that has fewer changed."
   },
   "grown": {
    "type": "number",
    "description": "Open opportunities with more findings than before, by the same rule and engine."
   },
   "regressed": {
    "type": "number",
    "description": "Verified fixes whose findings came back."
   },
   "no_longer_detected": {
    "type": "number",
    "description": "Untracked opportunities whose findings are gone (not counted as fixes)."
   },
   "recounted": {
    "type": "number",
    "description": "Opportunities counted differently with no change to the code to show for it (the rule or the engine changed, a suppression, code nobody touched)."
   }
  },
  "required": [
   "validated",
   "progress",
   "grown",
   "regressed",
   "no_longer_detected",
   "recounted"
  ]
 },
 "RunCounts": {
  "description": "A run by what it found.",
  "type": "object",
  "properties": {
   "run_id": {
    "type": "string"
   },
   "finding_count": {
    "type": "number"
   },
   "opportunity_count": {
    "type": "number"
   },
   "analyzed_at": {
    "type": "string"
   },
   "commit": {
    "type": [
     "string",
     "null"
    ]
   }
  },
  "required": [
   "run_id",
   "finding_count",
   "opportunity_count",
   "analyzed_at",
   "commit"
  ]
 },
 "SSOProvider": {
  "description": "A provider as its settings page reads it.",
  "type": "object",
  "properties": {
   "serviceProvider": {
    "type": [
     "object",
     "null"
    ],
    "properties": {
     "acsUrl": {
      "type": "string"
     },
     "entityId": {
      "type": "string"
     },
     "metadataUrl": {
      "type": "string"
     }
    },
    "required": [
     "acsUrl",
     "entityId",
     "metadataUrl"
    ],
    "description": "What to enter at the identity provider; null without PUBLIC_URL (SSO cannot run then)."
   },
   "provider": {
    "type": "string"
   },
   "displayName": {
    "type": "string"
   },
   "entityId": {
    "type": "string",
    "description": "Entity ID of the identity provider; responses must be issued by it."
   },
   "ssoUrl": {
    "type": "string",
    "description": "IdP single sign-on URL (HTTP-Redirect binding)."
   },
   "certificate": {
    "type": "string",
    "description": "IdP signing certificate (PEM or base64 body). Required."
   },
   "attributeMapping": {
    "type": "object",
    "properties": {
     "userId": {
      "type": "string"
     },
     "email": {
      "type": "string"
     },
     "firstName": {
      "type": "string"
     },
     "lastName": {
      "type": "string"
     },
     "role": {
      "type": "string"
     },
     "groups": {
      "type": "string"
     }
    },
    "required": [
     "userId",
     "email",
     "firstName",
     "lastName",
     "role",
     "groups"
    ]
   },
   "autoProvision": {
    "type": "boolean"
   },
   "defaultRole": {
    "type": "string",
    "enum": [
     "admin",
     "analyst",
     "viewer"
    ]
   },
   "groupRoleMapping": {
    "type": "object",
    "additionalProperties": {
     "type": "string",
     "enum": [
      "admin",
      "analyst",
      "viewer"
     ]
    }
   },
   "createdAt": {
    "type": "string"
   },
   "updatedAt": {
    "type": "string"
   }
  },
  "required": [
   "serviceProvider",
   "provider",
   "displayName",
   "entityId",
   "ssoUrl",
   "certificate",
   "attributeMapping",
   "autoProvision",
   "defaultRole",
   "groupRoleMapping",
   "createdAt",
   "updatedAt"
  ]
 },
 "ScheduledReport": {
  "type": "object",
  "properties": {
   "id": {
    "type": "string"
   },
   "name": {
    "type": "string"
   },
   "schedule": {
    "type": "string",
    "description": "5-field cron expression, evaluated in UTC."
   },
   "timezone": {
    "type": "string",
    "enum": [
     "UTC"
    ]
   },
   "formats": {
    "type": "array",
    "items": {
     "type": "string",
     "enum": [
      "json",
      "markdown",
      "html",
      "sarif"
     ]
    }
   },
   "projectId": {
    "type": "string",
    "description": "The project reported on (its id). Each report is the one report of its latest analysis."
   },
   "reanalyze": {
    "type": "boolean",
    "description": "Re-analyze the project's repository before writing the report, so it reflects the code as it is now."
   },
   "status": {
    "type": "string",
    "enum": [
     "error",
     "active",
     "paused"
    ]
   },
   "lastRunAt": {
    "type": [
     "string",
     "null"
    ]
   },
   "nextRunAt": {
    "type": [
     "string",
     "null"
    ],
    "description": "Null when the expression can never match again."
   },
   "totalRuns": {
    "type": "number"
   },
   "createdAt": {
    "type": "string"
   },
   "updatedAt": {
    "type": "string"
   }
  },
  "required": [
   "id",
   "name",
   "schedule",
   "timezone",
   "formats",
   "projectId",
   "reanalyze",
   "status",
   "lastRunAt",
   "nextRunAt",
   "totalRuns",
   "createdAt",
   "updatedAt"
  ]
 },
 "SearchResult": {
  "description": "What a search found: enough to choose it from a list, and to open it by its id.",
  "type": "object",
  "properties": {
   "type": {
    "type": "string",
    "enum": [
     "opportunity",
     "finding",
     "entity"
    ]
   },
   "id": {
    "type": "string"
   },
   "name": {
    "type": "string"
   },
   "match": {
    "type": "string",
    "description": "What holds the terms: the name, or the text or place that does when the name has none."
   },
   "place": {
    "type": [
     "string",
     "null"
    ],
    "description": "Where it is, its first place when there are several."
   },
   "severity": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info"
    ],
    "description": "Of a finding or an opportunity."
   },
   "status": {
    "type": "string",
    "enum": [
     "proposed",
     "accepted",
     "rejected",
     "in_progress",
     "implemented",
     "validated",
     "archived"
    ],
    "description": "Of an opportunity: where its decision stands."
   },
   "entity_type": {
    "type": "string",
    "description": "Of an entity: `file`, `function`, `api_route`, …"
   }
  },
  "required": [
   "type",
   "id",
   "name",
   "match",
   "place"
  ]
 },
 "ShownAgent": {
  "description": "An agent of a person's, as a list shows it: never what it gets in with.",
  "type": "object",
  "properties": {
   "owner": {
    "type": "string"
   },
   "name": {
    "type": "string",
    "description": "What it calls itself, and the site that says so when one does."
   },
   "id": {
    "type": "string"
   },
   "createdAt": {
    "type": "string"
   },
   "opens": {
    "type": "string",
    "enum": [
     "tools",
     "api"
    ]
   },
   "site": {
    "type": [
     "string",
     "null"
    ]
   },
   "role": {
    "type": "string",
    "enum": [
     "admin",
     "analyst",
     "viewer"
    ],
    "description": "The most it may do; never more than its person may, whenever it is used."
   },
   "lastUsedAt": {
    "type": [
     "string",
     "null"
    ]
   }
  },
  "required": [
   "name",
   "id",
   "createdAt",
   "opens",
   "site",
   "role",
   "lastUsedAt"
  ]
 },
 "ShownProject": {
  "description": "A project as the API gives it: its record, with what is known of it now.",
  "type": "object",
  "properties": {
   "commitsUrl": {
    "type": [
     "string",
     "null"
    ],
    "description": "Where its commits are on its repository's host: a commit's id follows it. Null for a directory and a host whose addresses are not known."
   },
   "engineChanged": {
    "type": "boolean",
    "description": "Whether its latest analysis was made by another version of the engine than the one running: what the project shows is what that version found, and only a new analysis says what this one finds. So was one made before runs recorded their engine."
   },
   "staysCurrent": {
    "type": "boolean",
    "description": "Whether the server keeps it current by itself: its own `keepCurrent`, or the server's setting where it has none."
   },
   "look": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/Look"
     },
     {
      "type": "null"
     }
    ],
    "description": "What the server saw when it last looked whether it is current; null before it did, and where it does not look."
   },
   "lastFailure": {
    "type": [
     "object",
     "null"
    ],
    "properties": {
     "at": {
      "type": "string"
     },
     "error": {
      "type": "string"
     }
    },
    "required": [
     "at",
     "error"
    ],
    "description": "The analysis after it failed, and why: what the project shows is what the one before found. Null or absent once one completes."
   },
   "commit": {
    "type": [
     "string",
     "null"
    ],
    "description": "The commit the latest analysis read: a repository that has it is this one, whatever address it was cloned from. Null or absent before one, for a directory without git, and where it was not kept yet."
   },
   "standing": {
    "anyOf": [
     {
      "$ref": "#/components/schemas/ProjectStanding"
     },
     {
      "type": "null"
     }
    ],
    "description": "Whether it passes its gate and what its inbox asks, counted; null until it has been analyzed."
   },
   "id": {
    "type": "string"
   },
   "name": {
    "type": "string"
   },
   "slug": {
    "type": "string"
   },
   "description": {
    "type": "string"
   },
   "repository": {
    "type": "string",
    "description": "Git URL or local path, as given."
   },
   "branch": {
    "type": [
     "string",
     "null"
    ],
    "description": "The branch analyzed (git URLs only); null = the repository's default branch."
   },
   "language": {
    "type": [
     "string",
     "null"
    ],
    "description": "Dominant source language of the latest analysis (null before one)."
   },
   "frameworks": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Frameworks detected by the latest analysis."
   },
   "healthScore": {
    "type": [
     "number",
     "null"
    ],
    "description": "Health score of the latest analysis (null before one)."
   },
   "lookupVulnerabilities": {
    "type": [
     "boolean",
     "null"
    ],
    "description": "An admin's choice for this project's lookup of known vulnerabilities (true: always ask, false: never); null or absent: the repository's own configuration decides, then the workspace's setting."
   },
   "modelReads": {
    "type": "boolean",
    "description": "Whether a model may read it. false, an admin's choice: no analysis of it is explained by one, and the assistant cannot look into it. Absent or true: it may, where the workspace has a model."
   },
   "explained": {
    "type": [
     "boolean",
     "null"
    ],
    "description": "An admin's choice for this project's analyses, whoever or whatever starts them: true, a model explains each; false, none that does not ask for it; null or absent, the server's setting."
   },
   "keepCurrent": {
    "type": [
     "boolean",
     "null"
    ],
    "description": "Whether the server keeps it current by itself (staying-current.ts): true or false, somebody's choice for this project; null or absent, the server's setting."
   },
   "asksOutside": {
    "type": "boolean",
    "description": "Whether its latest analysis asked something outside the repository (known vulnerabilities), whose answer changes without the code."
   },
   "lastAnalysis": {
    "type": [
     "string",
     "null"
    ]
   },
   "engineVersion": {
    "type": [
     "string",
     "null"
    ],
    "description": "The code that made the latest analysis's findings (the engine's `engineVersion`); absent on a project analyzed before runs recorded it."
   },
   "createdAt": {
    "type": "string"
   },
   "updatedAt": {
    "type": "string"
   }
  },
  "required": [
   "commitsUrl",
   "engineChanged",
   "staysCurrent",
   "look",
   "lastFailure",
   "commit",
   "standing",
   "id",
   "name",
   "slug",
   "description",
   "repository",
   "language",
   "frameworks",
   "healthScore",
   "lastAnalysis",
   "createdAt",
   "updatedAt"
  ]
 },
 "SourceLocation": {
  "type": "object",
  "properties": {
   "file": {
    "type": "string",
    "description": "File path (relative to repository root)."
   },
   "start_line": {
    "type": "number"
   },
   "end_line": {
    "type": "number"
   },
   "start_column": {
    "type": "number"
   },
   "end_column": {
    "type": "number"
   },
   "repository": {
    "type": "string"
   },
   "commit": {
    "type": "string"
   },
   "way": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/WayStep"
    },
    "description": "How what is wrong there is reached: the calls that hand a request's data on, or that lead to the work. Absent when it all happens at the place itself."
   },
   "beside": {
    "$ref": "#/components/schemas/PlaceBeside",
    "description": "Another place to read beside it, where what is wrong shows only next to what is right: the copy of the code that was repaired."
   },
   "severity": {
    "type": "string",
    "enum": [
     "critical",
     "high",
     "medium",
     "low",
     "info"
    ],
    "description": "How severe it is there, when that is not what it is listed under says: of three shell commands in a file, the one request data reaches. A place without it is as severe as its finding, or as the opportunity that lists it."
   }
  },
  "required": [
   "file"
  ]
 },
 "SourceLocationRef": {
  "type": "object",
  "properties": {
   "file": {
    "type": "string"
   },
   "start_line": {
    "type": "number"
   },
   "end_line": {
    "type": "number"
   },
   "start_column": {
    "type": "number"
   },
   "end_column": {
    "type": "number"
   },
   "repository": {
    "type": "string"
   },
   "commit": {
    "type": "string"
   }
  }
 },
 "Step": {
  "description": "Something looked up for an answer, in words.",
  "type": "object",
  "properties": {
   "id": {
    "type": "string"
   },
   "says": {
    "type": "string"
   },
   "ok": {
    "type": [
     "boolean",
     "null"
    ],
    "description": "null while it is being looked up."
   }
  },
  "required": [
   "id",
   "says",
   "ok"
  ]
 },
 "SuccessfulRun": {
  "description": "A run that completed: what it found, and the health it scored.",
  "type": "object",
  "properties": {
   "status": {
    "type": "string",
    "enum": [
     "success"
    ]
   },
   "error": {
    "type": "null"
   },
   "findingCount": {
    "type": "number",
    "description": "Number of findings produced."
   },
   "opportunityCount": {
    "type": "number",
    "description": "Open opportunities after the run."
   },
   "healthScore": {
    "type": "number",
    "description": "Health score of this run."
   },
   "dimensionCounts": {
    "type": "object",
    "additionalProperties": {
     "type": "number"
    },
    "description": "Findings per maturity dimension in this run (for trends)."
   },
   "project": {
    "type": "string",
    "description": "Project analyzed (its analyzed path)."
   },
   "commit": {
    "type": "string",
    "description": "The commit analyzed, when the project is a git repository: which code the run speaks for."
   },
   "production": {
    "$ref": "#/components/schemas/ProductionRunSummary",
    "description": "The production metrics read for this run, when the project has a source."
   },
   "explanations": {
    "$ref": "#/components/schemas/ExplanationOutcome",
    "description": "What the explanation step did in this run."
   },
   "suppressed": {
    "type": "number",
    "description": "Locations taken out by suppressions written in the repository."
   },
   "coverage": {
    "$ref": "#/components/schemas/AnalysisCoverage",
    "description": "What the run checked (see `AnalysisCache.coverage`)."
   },
   "engineVersion": {
    "type": "string",
    "description": "The code that made the run's findings (the engine's `engineVersion`); absent on a run from before it was recorded."
   },
   "id": {
    "type": "string",
    "description": "Unique run identifier."
   },
   "startedAt": {
    "type": "string",
    "description": "ISO-8601 timestamp of when the analysis started."
   },
   "completedAt": {
    "type": "string",
    "description": "ISO-8601 timestamp of when the analysis completed."
   },
   "durationMs": {
    "type": "number",
    "description": "Duration in milliseconds."
   },
   "includeReasoning": {
    "type": "boolean",
    "description": "Whether reasoning was included."
   }
  },
  "required": [
   "status",
   "error",
   "findingCount",
   "opportunityCount",
   "healthScore",
   "dimensionCounts",
   "project",
   "explanations",
   "suppressed",
   "id",
   "startedAt",
   "completedAt",
   "durationMs",
   "includeReasoning"
  ]
 },
 "SuppressedLocation": {
  "type": "object",
  "properties": {
   "rule_id": {
    "type": "string"
   },
   "file": {
    "type": "string"
   },
   "line": {
    "type": "number"
   },
   "reason": {
    "type": "string"
   },
   "by": {
    "type": "string",
    "description": "Where the suppression is written (`file:line`)."
   }
  },
  "required": [
   "rule_id",
   "file",
   "reason",
   "by"
  ]
 },
 "SuppressionsSaid": {
  "description": "What suppressions written in the repository took out, those that matched nothing, and those that cannot apply.",
  "type": "object",
  "properties": {
   "applied": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/SuppressedLocation"
    }
   },
   "unused": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "rules": {
       "type": "array",
       "items": {
        "type": "string"
       }
      },
      "reason": {
       "type": "string"
      },
      "at": {
       "type": "string"
      }
     },
     "required": [
      "rules",
      "reason",
      "at"
     ]
    }
   },
   "invalid": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "at": {
       "type": "string"
      },
      "text": {
       "type": "string"
      },
      "problem": {
       "type": "string"
      }
     },
     "required": [
      "at",
      "text",
      "problem"
     ]
    }
   }
  },
  "required": [
   "applied",
   "unused",
   "invalid"
  ]
 },
 "SystemMap": {
  "description": "The parts of a system and what they import of each other.",
  "type": "object",
  "properties": {
   "within": {
    "type": [
     "string",
     "null"
    ],
    "description": "The folder it is a map of; null for the whole project."
   },
   "parts": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/Part"
    }
   },
   "uses": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/PartUse"
    }
   },
   "circles": {
    "type": "array",
    "items": {
     "type": "array",
     "items": {
      "type": "string"
     }
    },
    "description": "The parts that import each other round in a circle, each circle once."
   },
   "unread": {
    "type": "number",
    "description": "Source files there in languages whose imports are not read: they are on no map."
   }
  },
  "required": [
   "within",
   "parts",
   "uses",
   "circles",
   "unread"
  ]
 },
 "SystemOffered": {
  "description": "A system that can be connected.",
  "type": "object",
  "properties": {
   "id": {
    "type": "string",
    "enum": [
     "github",
     "gitlab",
     "bitbucket",
     "azure",
     "jira",
     "linear"
    ]
   },
   "name": {
    "type": "string"
   },
   "home": {
    "type": [
     "string",
     "null"
    ],
    "description": "Its host, when it is the same for everybody; null where each customer has their own."
   },
   "example": {
    "type": [
     "string",
     "null"
    ],
    "description": "What a customer's own host is called, for one to be told how to write it."
   },
   "is_one_host": {
    "type": "boolean",
    "description": "Nobody has a host of their own of it: there is none to ask for."
   },
   "asks_email": {
    "type": "boolean"
   },
   "token_page": {
    "type": "string",
    "description": "Where a token is made, with `{host}` for the host."
   },
   "needs": {
    "type": "object",
    "properties": {
     "issues": {
      "type": [
       "string",
       "null"
      ]
     },
     "pull_requests": {
      "type": [
       "string",
       "null"
      ]
     }
    },
    "required": [
     "issues",
     "pull_requests"
    ],
    "description": "What a token has to be allowed, by what it is used for; null for what it does not do."
   },
   "calls": {
    "type": [
     "string",
     "null"
    ],
    "enum": [
     "pull request",
     "merge request",
     null
    ],
    "description": "What it calls a change put up for review; null for one that only tracks work."
   },
   "has_places": {
    "type": "boolean",
    "description": "Its issues are in places of their own, and not in a project's repository."
   }
  },
  "required": [
   "id",
   "name",
   "home",
   "example",
   "is_one_host",
   "asks_email",
   "token_page",
   "needs",
   "calls",
   "has_places"
  ]
 },
 "Timeline": {
  "type": "object",
  "properties": {
   "snapshots": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/TimelineSnapshot"
    },
    "description": "Successful runs, oldest first."
   },
   "trends": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/TrendSeries"
    }
   },
   "months": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/TimelineMonth"
    },
    "description": "From the first month something was recorded in to the last, newest first."
   },
   "events": {
    "type": "array",
    "items": {
     "$ref": "#/components/schemas/TimelineEvent"
    },
    "description": "Newest first."
   }
  },
  "required": [
   "snapshots",
   "trends",
   "months",
   "events"
  ]
 },
 "TimelineEvent": {
  "type": "object",
  "properties": {
   "id": {
    "type": "string"
   },
   "type": {
    "type": "string",
    "enum": [
     "no_longer_detected",
     "progress",
     "recounted",
     "fix_verified",
     "regression",
     "grew",
     "analysis",
     "analysis_failed"
    ]
   },
   "timestamp": {
    "type": "string"
   },
   "title": {
    "type": "string"
   },
   "description": {
    "type": "string"
   },
   "metadata": {
    "type": "object",
    "additionalProperties": {}
   }
  },
  "required": [
   "id",
   "type",
   "timestamp",
   "title",
   "description",
   "metadata"
  ]
 },
 "TimelineMonth": {
  "description": "One month (UTC) of a project: where its last analysis left it, and what was verified in it.",
  "type": "object",
  "properties": {
   "month": {
    "type": "string",
    "description": "`2026-12`."
   },
   "overall_health": {
    "type": [
     "number",
     "null"
    ],
    "description": "At the month's last completed analysis; null in a month without one."
   },
   "opportunity_count": {
    "type": [
     "number",
     "null"
    ]
   },
   "complete": {
    "type": [
     "boolean",
     "null"
    ],
    "description": "Of that analysis: every rule ran (null: not recorded, or no analysis), and its health is on the latest one's scale."
   },
   "same_scale": {
    "type": "boolean"
   },
   "changes": {
    "$ref": "#/components/schemas/RunChanges",
    "description": "What the month's analyses verified, from the ledger, whichever of them are still kept."
   },
   "days_to_fix": {
    "type": [
     "number",
     "null"
    ],
    "description": "Of the fixes verified in the month, the median number of days since the opportunity was first reported; null when none says."
   },
   "engine_changed": {
    "type": "boolean",
    "description": "Another version of the engine analyzed the project than before: part of what changed may be the rules, not the code."
   }
  },
  "required": [
   "month",
   "overall_health",
   "opportunity_count",
   "complete",
   "same_scale",
   "changes",
   "days_to_fix",
   "engine_changed"
  ]
 },
 "TimelineSnapshot": {
  "type": "object",
  "properties": {
   "id": {
    "type": "string",
    "description": "The analysis run."
   },
   "timestamp": {
    "type": "string"
   },
   "duration_ms": {
    "type": "number"
   },
   "model_ms": {
    "type": "number",
    "description": "Of that time, what the model's explanations took, when the run asked for them and recorded it."
   },
   "overall_health": {
    "type": "number"
   },
   "finding_count": {
    "type": "number"
   },
   "opportunity_count": {
    "type": "number",
    "description": "Open opportunities after the run."
   },
   "maturity_scores": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "dimension": {
       "type": "string"
      },
      "score": {
       "type": [
        "number",
        "null"
       ]
      },
      "findings": {
       "type": "number"
      }
     },
     "required": [
      "dimension",
      "score",
      "findings"
     ]
    },
    "description": "Per dimension, from the run's recorded finding counts; a score of null where none of its rules ran."
   },
   "coverage": {
    "$ref": "#/components/schemas/CoverageReport",
    "description": "What the run checked."
   },
   "same_scale": {
    "type": "boolean",
    "description": "Its health is on the latest analysis's scale (false: scored before the size of the code was counted, so not comparable with it)."
   },
   "changes": {
    "$ref": "#/components/schemas/RunChanges"
   }
  },
  "required": [
   "id",
   "timestamp",
   "duration_ms",
   "overall_health",
   "finding_count",
   "opportunity_count",
   "maturity_scores",
   "coverage",
   "same_scale",
   "changes"
  ]
 },
 "TrendPoint": {
  "description": "A single data point in the trend time series.",
  "type": "object",
  "properties": {
   "date": {
    "type": "string"
   },
   "findings": {
    "type": "number"
   },
   "opportunities": {
    "type": "number"
   },
   "health": {
    "type": "number",
    "description": "Health score recorded for that run."
   }
  },
  "required": [
   "date",
   "findings",
   "opportunities",
   "health"
  ]
 },
 "TrendSeries": {
  "type": "object",
  "properties": {
   "dimension": {
    "type": "string"
   },
   "data_points": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "timestamp": {
       "type": "string"
      },
      "value": {
       "type": "number"
      },
      "complete": {
       "type": [
        "boolean",
        "null"
       ]
      },
      "same_scale": {
       "type": "boolean"
      }
     },
     "required": [
      "timestamp",
      "value",
      "complete",
      "same_scale"
     ]
    },
    "description": "`complete`: every rule ran in that analysis (null: not recorded); a point from fewer rules is not like for like. `same_scale`: the point is on the latest analysis's scale (false: scored before the size of the code was counted)."
   }
  },
  "required": [
   "dimension",
   "data_points"
  ]
 },
 "UnreadableFile": {
  "description": "A file nothing was read of, and why, as a person reads it.",
  "type": "object",
  "properties": {
   "file": {
    "type": "string"
   },
   "reason": {
    "type": "string"
   }
  },
  "required": [
   "file",
   "reason"
  ]
 },
 "UseOfProject": {
  "description": "Whether something is turned on for a project, since when and by whom.",
  "type": "object",
  "properties": {
   "on": {
    "type": "boolean"
   },
   "since": {
    "type": [
     "string",
     "null"
    ]
   },
   "by": {
    "type": [
     "string",
     "null"
    ]
   }
  },
  "required": [
   "on",
   "since",
   "by"
  ]
 },
 "ValidationPlan": {
  "type": "object",
  "properties": {
   "steps": {
    "type": "array",
    "items": {
     "type": "object",
     "properties": {
      "description": {
       "type": "string"
      },
      "type": {
       "type": "string",
       "enum": [
        "review",
        "benchmark",
        "automated_test",
        "manual_test",
        "a_b_test",
        "monitoring"
       ]
      },
      "duration": {
       "type": "string"
      }
     },
     "required": [
      "description",
      "type"
     ]
    },
    "description": "Ordered validation steps."
   },
   "success_criteria": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Criteria that must be met for the opportunity to be considered validated."
   },
   "monitoring_duration": {
    "type": "string",
    "description": "How long to monitor after deployment."
   },
   "verified_by": {
    "type": "string",
    "enum": [
     "next_analysis",
     "history"
    ],
    "description": "What verifies a fix: the next analysis, once the rule no longer finds it in the code, or the history, for a rule that reads the git history (its steps say what in the history has to change, and when that can be)."
   },
   "check_yourself": {
    "type": "string",
    "description": "What no analysis can see of the fix, and a person has to do or look at: a password that was taken out of the code works until it is replaced."
   }
  },
  "required": [
   "steps",
   "success_criteria"
  ]
 },
 "WayStep": {
  "type": "object",
  "properties": {
   "says": {
    "type": "string"
   },
   "file": {
    "type": "string"
   },
   "start_line": {
    "type": "number"
   }
  },
  "required": [
   "says",
   "file",
   "start_line"
  ]
 },
 "WrittenFix": {
  "type": "object",
  "properties": {
   "finding_id": {
    "type": "string"
   },
   "proven": {
    "type": "boolean",
    "description": "Whether the rules proved it."
   },
   "because": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "Why it is not proven, a sentence each; empty when it is."
   },
   "says": {
    "type": "string",
    "description": "What it does, in the model's words."
   },
   "leaves": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "What it leaves to a person, in the model's words."
   },
   "diff": {
    "type": "string",
    "description": "The change as `git diff` writes it, with every credential in it redacted."
   },
   "applies": {
    "type": "boolean",
    "description": "Whether `git apply` takes that: not where something in it was redacted."
   },
   "verdict": {
    "type": [
     "string",
     "null"
    ],
    "description": "What the rules say of the change."
   },
   "commit": {
    "type": "string",
    "description": "The commit it was written for."
   },
   "model": {
    "type": "string"
   },
   "seen": {
    "type": "array",
    "items": {
     "type": "string"
    },
    "description": "The places elsewhere in the project it was shown, to do as they do: `file:line`."
   },
   "written_at": {
    "type": "string"
   },
   "answers": {
    "type": "number",
    "description": "How many answers it took."
   }
  },
  "required": [
   "finding_id",
   "proven",
   "because",
   "says",
   "leaves",
   "diff",
   "applies",
   "verdict",
   "commit",
   "model",
   "seen",
   "written_at",
   "answers"
  ]
 }
};
