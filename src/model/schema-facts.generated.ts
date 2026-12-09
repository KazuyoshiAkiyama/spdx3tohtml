export const RELATIONSHIP_TYPES: readonly string[] = [
  "affects",
  "amendedBy",
  "ancestorOf",
  "availableFrom",
  "configures",
  "contains",
  "coordinatedBy",
  "copiedTo",
  "delegatedTo",
  "dependsOn",
  "descendantOf",
  "describes",
  "doesNotAffect",
  "expandsTo",
  "exploitCreatedBy",
  "fixedBy",
  "fixedIn",
  "foundBy",
  "generates",
  "hasAddedFile",
  "hasAssessmentFor",
  "hasAssociatedVulnerability",
  "hasConcludedLicense",
  "hasDataFile",
  "hasDeclaredLicense",
  "hasDeletedFile",
  "hasDependencyManifest",
  "hasDistributionArtifact",
  "hasDocumentation",
  "hasDynamicLink",
  "hasEvidence",
  "hasExample",
  "hasHost",
  "hasInput",
  "hasMetadata",
  "hasOptionalComponent",
  "hasOptionalDependency",
  "hasOutput",
  "hasPrerequisite",
  "hasProvidedDependency",
  "hasRequirement",
  "hasSpecification",
  "hasStaticLink",
  "hasTest",
  "hasTestCase",
  "hasVariant",
  "invokedBy",
  "modifiedBy",
  "other",
  "packagedBy",
  "patchedBy",
  "publishedBy",
  "reportedBy",
  "republishedBy",
  "serializedInArtifact",
  "testedOn",
  "trainedOn",
  "underInvestigationFor",
  "usesTool"
];

export const REFERENCE_KEYS: readonly string[] = [
  "ai_energyConsumption",
  "ai_finetuningEnergyConsumption",
  "ai_hyperparameter",
  "ai_inferenceEnergyConsumption",
  "ai_metric",
  "ai_metricDecisionThreshold",
  "ai_trainingEnergyConsumption",
  "build_configSourceDigest",
  "build_environment",
  "build_parameter",
  "createdBy",
  "createdUsing",
  "creationInfo",
  "dataLicense",
  "dataset_sensor",
  "definingArtifact",
  "element",
  "expandedlicensing_member",
  "expandedlicensing_subjectAddition",
  "expandedlicensing_subjectExtendableLicense",
  "expandedlicensing_subjectLicense",
  "extension",
  "extension_cdxProperty",
  "externalIdentifier",
  "externalRef",
  "from",
  "import",
  "namespaceMap",
  "originatedBy",
  "rootElement",
  "security_assessedElement",
  "simplelicensing_customIdToUri",
  "software_byteRange",
  "software_contentIdentifier",
  "software_lineRange",
  "software_snippetFromFile",
  "subject",
  "suppliedBy",
  "to",
  "verifiedUsing"
];

export const CLASS_PARENTS: readonly (readonly [string, readonly string[]])[] = [
  [
    "Agent",
    [
      "Element"
    ]
  ],
  [
    "Annotation",
    [
      "Element"
    ]
  ],
  [
    "AnnotationType",
    []
  ],
  [
    "Artifact",
    [
      "Element"
    ]
  ],
  [
    "Bom",
    [
      "Bundle"
    ]
  ],
  [
    "Bundle",
    [
      "ElementCollection"
    ]
  ],
  [
    "CreationInfo",
    []
  ],
  [
    "DictionaryEntry",
    []
  ],
  [
    "Element",
    []
  ],
  [
    "ElementCollection",
    [
      "Element"
    ]
  ],
  [
    "ExternalIdentifier",
    []
  ],
  [
    "ExternalIdentifierType",
    []
  ],
  [
    "ExternalMap",
    []
  ],
  [
    "ExternalRef",
    []
  ],
  [
    "ExternalRefType",
    []
  ],
  [
    "Hash",
    [
      "IntegrityMethod"
    ]
  ],
  [
    "HashAlgorithm",
    []
  ],
  [
    "IndividualElement",
    [
      "Element"
    ]
  ],
  [
    "IntegrityMethod",
    []
  ],
  [
    "LifecycleScopeType",
    []
  ],
  [
    "LifecycleScopedRelationship",
    [
      "Relationship"
    ]
  ],
  [
    "NamespaceMap",
    []
  ],
  [
    "Organization",
    [
      "Agent"
    ]
  ],
  [
    "PackageVerificationCode",
    [
      "IntegrityMethod"
    ]
  ],
  [
    "Person",
    [
      "Agent"
    ]
  ],
  [
    "PositiveIntegerRange",
    []
  ],
  [
    "PresenceType",
    []
  ],
  [
    "ProfileIdentifierType",
    []
  ],
  [
    "Relationship",
    [
      "Element"
    ]
  ],
  [
    "RelationshipCompleteness",
    []
  ],
  [
    "RelationshipType",
    []
  ],
  [
    "SoftwareAgent",
    [
      "Agent"
    ]
  ],
  [
    "SpdxDocument",
    [
      "ElementCollection"
    ]
  ],
  [
    "SupportType",
    []
  ],
  [
    "Tool",
    [
      "Element"
    ]
  ],
  [
    "ai_AIPackage",
    [
      "software_Package"
    ]
  ],
  [
    "ai_EnergyConsumption",
    []
  ],
  [
    "ai_EnergyConsumptionDescription",
    []
  ],
  [
    "ai_EnergyUnitType",
    []
  ],
  [
    "ai_SafetyRiskAssessmentType",
    []
  ],
  [
    "build_Build",
    [
      "Element"
    ]
  ],
  [
    "dataset_ConfidentialityLevelType",
    []
  ],
  [
    "dataset_DatasetAvailabilityType",
    []
  ],
  [
    "dataset_DatasetPackage",
    [
      "software_Package"
    ]
  ],
  [
    "dataset_DatasetType",
    []
  ],
  [
    "expandedlicensing_ConjunctiveLicenseSet",
    [
      "simplelicensing_AnyLicenseInfo"
    ]
  ],
  [
    "expandedlicensing_CustomLicense",
    [
      "expandedlicensing_License"
    ]
  ],
  [
    "expandedlicensing_CustomLicenseAddition",
    [
      "expandedlicensing_LicenseAddition"
    ]
  ],
  [
    "expandedlicensing_DisjunctiveLicenseSet",
    [
      "simplelicensing_AnyLicenseInfo"
    ]
  ],
  [
    "expandedlicensing_ExtendableLicense",
    [
      "simplelicensing_AnyLicenseInfo"
    ]
  ],
  [
    "expandedlicensing_IndividualLicensingInfo",
    [
      "simplelicensing_AnyLicenseInfo"
    ]
  ],
  [
    "expandedlicensing_License",
    [
      "expandedlicensing_ExtendableLicense"
    ]
  ],
  [
    "expandedlicensing_LicenseAddition",
    [
      "Element"
    ]
  ],
  [
    "expandedlicensing_ListedLicense",
    [
      "expandedlicensing_License"
    ]
  ],
  [
    "expandedlicensing_ListedLicenseException",
    [
      "expandedlicensing_LicenseAddition"
    ]
  ],
  [
    "expandedlicensing_OrLaterOperator",
    [
      "expandedlicensing_ExtendableLicense"
    ]
  ],
  [
    "expandedlicensing_WithAdditionOperator",
    [
      "simplelicensing_AnyLicenseInfo"
    ]
  ],
  [
    "extension_CdxPropertiesExtension",
    [
      "extension_Extension"
    ]
  ],
  [
    "extension_CdxPropertyEntry",
    []
  ],
  [
    "extension_Extension",
    []
  ],
  [
    "security_CvssSeverityType",
    []
  ],
  [
    "security_CvssV2VulnAssessmentRelationship",
    [
      "security_VulnAssessmentRelationship"
    ]
  ],
  [
    "security_CvssV3VulnAssessmentRelationship",
    [
      "security_VulnAssessmentRelationship"
    ]
  ],
  [
    "security_CvssV4VulnAssessmentRelationship",
    [
      "security_VulnAssessmentRelationship"
    ]
  ],
  [
    "security_EpssVulnAssessmentRelationship",
    [
      "security_VulnAssessmentRelationship"
    ]
  ],
  [
    "security_ExploitCatalogType",
    []
  ],
  [
    "security_ExploitCatalogVulnAssessmentRelationship",
    [
      "security_VulnAssessmentRelationship"
    ]
  ],
  [
    "security_SsvcDecisionType",
    []
  ],
  [
    "security_SsvcVulnAssessmentRelationship",
    [
      "security_VulnAssessmentRelationship"
    ]
  ],
  [
    "security_VexAffectedVulnAssessmentRelationship",
    [
      "security_VexVulnAssessmentRelationship"
    ]
  ],
  [
    "security_VexFixedVulnAssessmentRelationship",
    [
      "security_VexVulnAssessmentRelationship"
    ]
  ],
  [
    "security_VexJustificationType",
    []
  ],
  [
    "security_VexNotAffectedVulnAssessmentRelationship",
    [
      "security_VexVulnAssessmentRelationship"
    ]
  ],
  [
    "security_VexUnderInvestigationVulnAssessmentRelationship",
    [
      "security_VexVulnAssessmentRelationship"
    ]
  ],
  [
    "security_VexVulnAssessmentRelationship",
    [
      "security_VulnAssessmentRelationship"
    ]
  ],
  [
    "security_VulnAssessmentRelationship",
    [
      "Relationship"
    ]
  ],
  [
    "security_Vulnerability",
    [
      "Artifact"
    ]
  ],
  [
    "simplelicensing_AnyLicenseInfo",
    [
      "Element"
    ]
  ],
  [
    "simplelicensing_LicenseExpression",
    [
      "simplelicensing_AnyLicenseInfo"
    ]
  ],
  [
    "simplelicensing_SimpleLicensingText",
    [
      "Element"
    ]
  ],
  [
    "software_ContentIdentifier",
    [
      "IntegrityMethod"
    ]
  ],
  [
    "software_ContentIdentifierType",
    []
  ],
  [
    "software_File",
    [
      "software_SoftwareArtifact"
    ]
  ],
  [
    "software_FileKindType",
    []
  ],
  [
    "software_Package",
    [
      "software_SoftwareArtifact"
    ]
  ],
  [
    "software_Sbom",
    [
      "Bom"
    ]
  ],
  [
    "software_SbomType",
    []
  ],
  [
    "software_Snippet",
    [
      "software_SoftwareArtifact"
    ]
  ],
  [
    "software_SoftwareArtifact",
    [
      "Artifact"
    ]
  ],
  [
    "software_SoftwarePurpose",
    []
  ]
];

export const CONCRETE_CLASSES: readonly string[] = [
  "Agent",
  "Annotation",
  "AnnotationType",
  "Bom",
  "Bundle",
  "CreationInfo",
  "DictionaryEntry",
  "ExternalIdentifier",
  "ExternalIdentifierType",
  "ExternalMap",
  "ExternalRef",
  "ExternalRefType",
  "Hash",
  "HashAlgorithm",
  "IndividualElement",
  "LifecycleScopeType",
  "LifecycleScopedRelationship",
  "NamespaceMap",
  "Organization",
  "PackageVerificationCode",
  "Person",
  "PositiveIntegerRange",
  "PresenceType",
  "ProfileIdentifierType",
  "Relationship",
  "RelationshipCompleteness",
  "RelationshipType",
  "SoftwareAgent",
  "SpdxDocument",
  "SupportType",
  "Tool",
  "ai_AIPackage",
  "ai_EnergyConsumption",
  "ai_EnergyConsumptionDescription",
  "ai_EnergyUnitType",
  "ai_SafetyRiskAssessmentType",
  "build_Build",
  "dataset_ConfidentialityLevelType",
  "dataset_DatasetAvailabilityType",
  "dataset_DatasetPackage",
  "dataset_DatasetType",
  "expandedlicensing_ConjunctiveLicenseSet",
  "expandedlicensing_CustomLicense",
  "expandedlicensing_CustomLicenseAddition",
  "expandedlicensing_DisjunctiveLicenseSet",
  "expandedlicensing_IndividualLicensingInfo",
  "expandedlicensing_ListedLicense",
  "expandedlicensing_ListedLicenseException",
  "expandedlicensing_OrLaterOperator",
  "expandedlicensing_WithAdditionOperator",
  "extension_CdxPropertiesExtension",
  "extension_CdxPropertyEntry",
  "extension_Extension",
  "security_CvssSeverityType",
  "security_CvssV2VulnAssessmentRelationship",
  "security_CvssV3VulnAssessmentRelationship",
  "security_CvssV4VulnAssessmentRelationship",
  "security_EpssVulnAssessmentRelationship",
  "security_ExploitCatalogType",
  "security_ExploitCatalogVulnAssessmentRelationship",
  "security_SsvcDecisionType",
  "security_SsvcVulnAssessmentRelationship",
  "security_VexAffectedVulnAssessmentRelationship",
  "security_VexFixedVulnAssessmentRelationship",
  "security_VexJustificationType",
  "security_VexNotAffectedVulnAssessmentRelationship",
  "security_VexUnderInvestigationVulnAssessmentRelationship",
  "security_Vulnerability",
  "simplelicensing_LicenseExpression",
  "simplelicensing_SimpleLicensingText",
  "software_ContentIdentifier",
  "software_ContentIdentifierType",
  "software_File",
  "software_FileKindType",
  "software_Package",
  "software_Sbom",
  "software_SbomType",
  "software_Snippet",
  "software_SoftwarePurpose"
];

export type PropertyKind = 'string' | 'dateTime' | 'uri' | 'number' | 'integer' | 'boolean' | 'enum' | 'ref' | 'object';

export interface PropertyFact {
  key: string;
  kind: PropertyKind;
  required: boolean;
  many: boolean;
  minItems?: number;
  minimum?: number;
  of?: string;
  values?: readonly string[];
}

export const CLASS_PROPERTIES: readonly (readonly [string, readonly PropertyFact[]])[] = [
  ["Agent", []],
  ["Annotation", [
    {"key":"annotationType","kind":"enum","required":true,"many":false,"values":["other","review"]},
    {"key":"contentType","kind":"string","required":false,"many":false},
    {"key":"statement","kind":"string","required":false,"many":false},
    {"key":"subject","kind":"ref","required":true,"many":false,"of":"Element"},
  ]],
  ["AnnotationType", []],
  ["Artifact", [
    {"key":"builtTime","kind":"dateTime","required":false,"many":false},
    {"key":"originatedBy","kind":"ref","required":false,"many":true,"of":"Agent"},
    {"key":"releaseTime","kind":"dateTime","required":false,"many":false},
    {"key":"standardName","kind":"string","required":false,"many":true},
    {"key":"suppliedBy","kind":"ref","required":false,"many":false,"of":"Agent"},
    {"key":"supportLevel","kind":"enum","required":false,"many":true,"values":["deployed","development","endOfSupport","limitedSupport","noAssertion","noSupport","support"]},
    {"key":"validUntilTime","kind":"dateTime","required":false,"many":false},
  ]],
  ["Bom", []],
  ["Bundle", [
    {"key":"context","kind":"string","required":false,"many":false},
  ]],
  ["CreationInfo", [
    {"key":"comment","kind":"string","required":false,"many":false},
    {"key":"created","kind":"dateTime","required":true,"many":false},
    {"key":"createdBy","kind":"ref","required":true,"many":true,"minItems":1,"of":"Agent"},
    {"key":"createdUsing","kind":"ref","required":false,"many":true,"of":"Tool"},
    {"key":"specVersion","kind":"string","required":true,"many":false},
  ]],
  ["DictionaryEntry", [
    {"key":"key","kind":"string","required":true,"many":false},
    {"key":"value","kind":"string","required":false,"many":false},
  ]],
  ["Element", [
    {"key":"comment","kind":"string","required":false,"many":false},
    {"key":"creationInfo","kind":"object","required":true,"many":false,"of":"CreationInfo"},
    {"key":"description","kind":"string","required":false,"many":false},
    {"key":"extension","kind":"object","required":false,"many":true,"of":"extension_Extension"},
    {"key":"externalIdentifier","kind":"object","required":false,"many":true,"of":"ExternalIdentifier"},
    {"key":"externalRef","kind":"object","required":false,"many":true,"of":"ExternalRef"},
    {"key":"name","kind":"string","required":false,"many":false},
    {"key":"summary","kind":"string","required":false,"many":false},
    {"key":"verifiedUsing","kind":"object","required":false,"many":true,"of":"IntegrityMethod"},
  ]],
  ["ElementCollection", [
    {"key":"element","kind":"ref","required":false,"many":true,"of":"Element"},
    {"key":"profileConformance","kind":"enum","required":false,"many":true,"values":["ai","build","core","dataset","expandedLicensing","extension","lite","security","simpleLicensing","software"]},
    {"key":"rootElement","kind":"ref","required":false,"many":true,"of":"Element"},
  ]],
  ["ExternalIdentifier", [
    {"key":"comment","kind":"string","required":false,"many":false},
    {"key":"externalIdentifierType","kind":"enum","required":true,"many":false,"values":["cpe22","cpe23","cve","email","gitoid","other","packageUrl","securityOther","swhid","swid","urlScheme"]},
    {"key":"identifier","kind":"string","required":true,"many":false},
    {"key":"identifierLocator","kind":"uri","required":false,"many":true},
    {"key":"issuingAuthority","kind":"string","required":false,"many":false},
  ]],
  ["ExternalIdentifierType", []],
  ["ExternalMap", [
    {"key":"definingArtifact","kind":"ref","required":false,"many":false,"of":"Artifact"},
    {"key":"externalSpdxId","kind":"uri","required":true,"many":false},
    {"key":"locationHint","kind":"uri","required":false,"many":false},
    {"key":"verifiedUsing","kind":"object","required":false,"many":true,"of":"IntegrityMethod"},
  ]],
  ["ExternalRef", [
    {"key":"comment","kind":"string","required":false,"many":false},
    {"key":"contentType","kind":"string","required":false,"many":false},
    {"key":"externalRefType","kind":"enum","required":false,"many":false,"values":["altDownloadLocation","altWebPage","binaryArtifact","bower","buildMeta","buildSystem","certificationReport","chat","componentAnalysisReport","cwe","documentation","dynamicAnalysisReport","eolNotice","exportControlAssessment","funding","issueTracker","license","mailingList","mavenCentral","metrics","npm","nuget","other","privacyAssessment","productMetadata","purchaseOrder","qualityAssessmentReport","releaseHistory","releaseNotes","riskAssessment","runtimeAnalysisReport","secureSoftwareAttestation","securityAdversaryModel","securityAdvisory","securityFix","securityOther","securityPenTestReport","securityPolicy","securityThreatModel","socialMedia","sourceArtifact","staticAnalysisReport","support","vcs","vulnerabilityDisclosureReport","vulnerabilityExploitabilityAssessment"]},
    {"key":"locator","kind":"string","required":false,"many":true},
  ]],
  ["ExternalRefType", []],
  ["Hash", [
    {"key":"algorithm","kind":"enum","required":true,"many":false,"values":["adler32","blake2b256","blake2b384","blake2b512","blake3","crystalsDilithium","crystalsKyber","falcon","md2","md4","md5","md6","other","sha1","sha224","sha256","sha384","sha3_224","sha3_256","sha3_384","sha3_512","sha512"]},
    {"key":"hashValue","kind":"string","required":true,"many":false},
  ]],
  ["HashAlgorithm", []],
  ["IndividualElement", []],
  ["IntegrityMethod", [
    {"key":"comment","kind":"string","required":false,"many":false},
  ]],
  ["LifecycleScopeType", []],
  ["LifecycleScopedRelationship", [
    {"key":"scope","kind":"enum","required":false,"many":false,"values":["build","design","development","other","runtime","test"]},
  ]],
  ["NamespaceMap", [
    {"key":"namespace","kind":"uri","required":true,"many":false},
    {"key":"prefix","kind":"string","required":true,"many":false},
  ]],
  ["Organization", []],
  ["PackageVerificationCode", [
    {"key":"algorithm","kind":"enum","required":true,"many":false,"values":["adler32","blake2b256","blake2b384","blake2b512","blake3","crystalsDilithium","crystalsKyber","falcon","md2","md4","md5","md6","other","sha1","sha224","sha256","sha384","sha3_224","sha3_256","sha3_384","sha3_512","sha512"]},
    {"key":"hashValue","kind":"string","required":true,"many":false},
    {"key":"packageVerificationCodeExcludedFile","kind":"string","required":false,"many":true},
  ]],
  ["Person", []],
  ["PositiveIntegerRange", [
    {"key":"beginIntegerRange","kind":"integer","required":true,"many":false,"minimum":1},
    {"key":"endIntegerRange","kind":"integer","required":true,"many":false,"minimum":1},
  ]],
  ["PresenceType", []],
  ["ProfileIdentifierType", []],
  ["Relationship", [
    {"key":"completeness","kind":"enum","required":false,"many":false,"values":["complete","incomplete","noAssertion"]},
    {"key":"endTime","kind":"dateTime","required":false,"many":false},
    {"key":"from","kind":"ref","required":true,"many":false,"of":"Element"},
    {"key":"relationshipType","kind":"enum","required":true,"many":false,"values":["affects","amendedBy","ancestorOf","availableFrom","configures","contains","coordinatedBy","copiedTo","delegatedTo","dependsOn","descendantOf","describes","doesNotAffect","expandsTo","exploitCreatedBy","fixedBy","fixedIn","foundBy","generates","hasAddedFile","hasAssessmentFor","hasAssociatedVulnerability","hasConcludedLicense","hasDataFile","hasDeclaredLicense","hasDeletedFile","hasDependencyManifest","hasDistributionArtifact","hasDocumentation","hasDynamicLink","hasEvidence","hasExample","hasHost","hasInput","hasMetadata","hasOptionalComponent","hasOptionalDependency","hasOutput","hasPrerequisite","hasProvidedDependency","hasRequirement","hasSpecification","hasStaticLink","hasTest","hasTestCase","hasVariant","invokedBy","modifiedBy","other","packagedBy","patchedBy","publishedBy","reportedBy","republishedBy","serializedInArtifact","testedOn","trainedOn","underInvestigationFor","usesTool"]},
    {"key":"startTime","kind":"dateTime","required":false,"many":false},
    {"key":"to","kind":"ref","required":true,"many":true,"minItems":1,"of":"Element"},
  ]],
  ["RelationshipCompleteness", []],
  ["RelationshipType", []],
  ["SoftwareAgent", []],
  ["SpdxDocument", [
    {"key":"dataLicense","kind":"ref","required":false,"many":false,"of":"simplelicensing_AnyLicenseInfo"},
    {"key":"import","kind":"object","required":false,"many":true,"of":"ExternalMap"},
    {"key":"namespaceMap","kind":"object","required":false,"many":true,"of":"NamespaceMap"},
  ]],
  ["SupportType", []],
  ["Tool", []],
  ["ai_AIPackage", [
    {"key":"ai_autonomyType","kind":"enum","required":false,"many":false,"values":["no","noAssertion","yes"]},
    {"key":"ai_domain","kind":"string","required":false,"many":true},
    {"key":"ai_energyConsumption","kind":"object","required":false,"many":false,"of":"ai_EnergyConsumption"},
    {"key":"ai_hyperparameter","kind":"object","required":false,"many":true,"of":"DictionaryEntry"},
    {"key":"ai_informationAboutApplication","kind":"string","required":false,"many":false},
    {"key":"ai_informationAboutTraining","kind":"string","required":false,"many":false},
    {"key":"ai_limitation","kind":"string","required":false,"many":false},
    {"key":"ai_metric","kind":"object","required":false,"many":true,"of":"DictionaryEntry"},
    {"key":"ai_metricDecisionThreshold","kind":"object","required":false,"many":true,"of":"DictionaryEntry"},
    {"key":"ai_modelDataPreprocessing","kind":"string","required":false,"many":true},
    {"key":"ai_modelExplainability","kind":"string","required":false,"many":true},
    {"key":"ai_safetyRiskAssessment","kind":"enum","required":false,"many":false,"values":["high","low","medium","serious"]},
    {"key":"ai_standardCompliance","kind":"string","required":false,"many":true},
    {"key":"ai_typeOfModel","kind":"string","required":false,"many":true},
    {"key":"ai_useSensitivePersonalInformation","kind":"enum","required":false,"many":false,"values":["no","noAssertion","yes"]},
  ]],
  ["ai_EnergyConsumption", [
    {"key":"ai_finetuningEnergyConsumption","kind":"object","required":false,"many":true,"of":"ai_EnergyConsumptionDescription"},
    {"key":"ai_inferenceEnergyConsumption","kind":"object","required":false,"many":true,"of":"ai_EnergyConsumptionDescription"},
    {"key":"ai_trainingEnergyConsumption","kind":"object","required":false,"many":true,"of":"ai_EnergyConsumptionDescription"},
  ]],
  ["ai_EnergyConsumptionDescription", [
    {"key":"ai_energyQuantity","kind":"number","required":true,"many":false},
    {"key":"ai_energyUnit","kind":"enum","required":true,"many":false,"values":["kilowattHour","megajoule","other"]},
  ]],
  ["ai_EnergyUnitType", []],
  ["ai_SafetyRiskAssessmentType", []],
  ["build_Build", [
    {"key":"build_buildEndTime","kind":"dateTime","required":false,"many":false},
    {"key":"build_buildId","kind":"string","required":false,"many":false},
    {"key":"build_buildStartTime","kind":"dateTime","required":false,"many":false},
    {"key":"build_buildType","kind":"uri","required":true,"many":false},
    {"key":"build_configSourceDigest","kind":"object","required":false,"many":true,"of":"Hash"},
    {"key":"build_configSourceEntrypoint","kind":"string","required":false,"many":true},
    {"key":"build_configSourceUri","kind":"uri","required":false,"many":true},
    {"key":"build_environment","kind":"object","required":false,"many":true,"of":"DictionaryEntry"},
    {"key":"build_parameter","kind":"object","required":false,"many":true,"of":"DictionaryEntry"},
  ]],
  ["dataset_ConfidentialityLevelType", []],
  ["dataset_DatasetAvailabilityType", []],
  ["dataset_DatasetPackage", [
    {"key":"dataset_anonymizationMethodUsed","kind":"string","required":false,"many":true},
    {"key":"dataset_confidentialityLevel","kind":"enum","required":false,"many":false,"values":["amber","clear","green","red"]},
    {"key":"dataset_dataCollectionProcess","kind":"string","required":false,"many":false},
    {"key":"dataset_dataPreprocessing","kind":"string","required":false,"many":true},
    {"key":"dataset_datasetAvailability","kind":"enum","required":false,"many":false,"values":["clickthrough","directDownload","query","registration","scrapingScript"]},
    {"key":"dataset_datasetNoise","kind":"string","required":false,"many":false},
    {"key":"dataset_datasetSize","kind":"integer","required":false,"many":false,"minimum":0},
    {"key":"dataset_datasetType","kind":"enum","required":true,"many":true,"minItems":1,"values":["audio","categorical","graph","image","noAssertion","numeric","other","sensor","structured","syntactic","text","timeseries","timestamp","video"]},
    {"key":"dataset_datasetUpdateMechanism","kind":"string","required":false,"many":false},
    {"key":"dataset_hasSensitivePersonalInformation","kind":"enum","required":false,"many":false,"values":["no","noAssertion","yes"]},
    {"key":"dataset_intendedUse","kind":"string","required":false,"many":false},
    {"key":"dataset_knownBias","kind":"string","required":false,"many":true},
    {"key":"dataset_sensor","kind":"object","required":false,"many":true,"of":"DictionaryEntry"},
  ]],
  ["dataset_DatasetType", []],
  ["expandedlicensing_ConjunctiveLicenseSet", [
    {"key":"expandedlicensing_member","kind":"ref","required":true,"many":true,"minItems":2,"of":"simplelicensing_AnyLicenseInfo"},
  ]],
  ["expandedlicensing_CustomLicense", []],
  ["expandedlicensing_CustomLicenseAddition", []],
  ["expandedlicensing_DisjunctiveLicenseSet", [
    {"key":"expandedlicensing_member","kind":"ref","required":true,"many":true,"minItems":2,"of":"simplelicensing_AnyLicenseInfo"},
  ]],
  ["expandedlicensing_ExtendableLicense", []],
  ["expandedlicensing_IndividualLicensingInfo", []],
  ["expandedlicensing_License", [
    {"key":"expandedlicensing_isDeprecatedLicenseId","kind":"boolean","required":false,"many":false},
    {"key":"expandedlicensing_isFsfLibre","kind":"boolean","required":false,"many":false},
    {"key":"expandedlicensing_isOsiApproved","kind":"boolean","required":false,"many":false},
    {"key":"expandedlicensing_licenseXml","kind":"string","required":false,"many":false},
    {"key":"expandedlicensing_obsoletedBy","kind":"string","required":false,"many":false},
    {"key":"expandedlicensing_seeAlso","kind":"uri","required":false,"many":true},
    {"key":"expandedlicensing_standardLicenseHeader","kind":"string","required":false,"many":false},
    {"key":"expandedlicensing_standardLicenseTemplate","kind":"string","required":false,"many":false},
    {"key":"simplelicensing_licenseText","kind":"string","required":true,"many":false},
  ]],
  ["expandedlicensing_LicenseAddition", [
    {"key":"expandedlicensing_additionText","kind":"string","required":true,"many":false},
    {"key":"expandedlicensing_isDeprecatedAdditionId","kind":"boolean","required":false,"many":false},
    {"key":"expandedlicensing_licenseXml","kind":"string","required":false,"many":false},
    {"key":"expandedlicensing_obsoletedBy","kind":"string","required":false,"many":false},
    {"key":"expandedlicensing_seeAlso","kind":"uri","required":false,"many":true},
    {"key":"expandedlicensing_standardAdditionTemplate","kind":"string","required":false,"many":false},
  ]],
  ["expandedlicensing_ListedLicense", [
    {"key":"expandedlicensing_deprecatedVersion","kind":"string","required":false,"many":false},
    {"key":"expandedlicensing_listVersionAdded","kind":"string","required":false,"many":false},
  ]],
  ["expandedlicensing_ListedLicenseException", [
    {"key":"expandedlicensing_deprecatedVersion","kind":"string","required":false,"many":false},
    {"key":"expandedlicensing_listVersionAdded","kind":"string","required":false,"many":false},
  ]],
  ["expandedlicensing_OrLaterOperator", [
    {"key":"expandedlicensing_subjectLicense","kind":"ref","required":true,"many":false,"of":"expandedlicensing_License"},
  ]],
  ["expandedlicensing_WithAdditionOperator", [
    {"key":"expandedlicensing_subjectAddition","kind":"ref","required":true,"many":false,"of":"expandedlicensing_LicenseAddition"},
    {"key":"expandedlicensing_subjectExtendableLicense","kind":"ref","required":true,"many":false,"of":"expandedlicensing_ExtendableLicense"},
  ]],
  ["extension_CdxPropertiesExtension", [
    {"key":"extension_cdxProperty","kind":"object","required":true,"many":true,"minItems":1,"of":"extension_CdxPropertyEntry"},
  ]],
  ["extension_CdxPropertyEntry", [
    {"key":"extension_cdxPropName","kind":"string","required":true,"many":false},
    {"key":"extension_cdxPropValue","kind":"string","required":false,"many":false},
  ]],
  ["extension_Extension", []],
  ["security_CvssSeverityType", []],
  ["security_CvssV2VulnAssessmentRelationship", [
    {"key":"security_score","kind":"number","required":true,"many":false},
    {"key":"security_vectorString","kind":"string","required":true,"many":false},
  ]],
  ["security_CvssV3VulnAssessmentRelationship", [
    {"key":"security_score","kind":"number","required":true,"many":false},
    {"key":"security_severity","kind":"enum","required":true,"many":false,"values":["critical","high","low","medium","none"]},
    {"key":"security_vectorString","kind":"string","required":true,"many":false},
  ]],
  ["security_CvssV4VulnAssessmentRelationship", [
    {"key":"security_score","kind":"number","required":true,"many":false},
    {"key":"security_severity","kind":"enum","required":true,"many":false,"values":["critical","high","low","medium","none"]},
    {"key":"security_vectorString","kind":"string","required":true,"many":false},
  ]],
  ["security_EpssVulnAssessmentRelationship", [
    {"key":"security_percentile","kind":"number","required":true,"many":false},
    {"key":"security_probability","kind":"number","required":true,"many":false},
  ]],
  ["security_ExploitCatalogType", []],
  ["security_ExploitCatalogVulnAssessmentRelationship", [
    {"key":"security_catalogType","kind":"enum","required":true,"many":false,"values":["kev","other"]},
    {"key":"security_exploited","kind":"boolean","required":true,"many":false},
    {"key":"security_locator","kind":"uri","required":true,"many":false},
  ]],
  ["security_SsvcDecisionType", []],
  ["security_SsvcVulnAssessmentRelationship", [
    {"key":"security_decisionType","kind":"enum","required":true,"many":false,"values":["act","attend","track","trackStar"]},
  ]],
  ["security_VexAffectedVulnAssessmentRelationship", [
    {"key":"security_actionStatement","kind":"string","required":true,"many":false},
    {"key":"security_actionStatementTime","kind":"dateTime","required":false,"many":false},
  ]],
  ["security_VexFixedVulnAssessmentRelationship", []],
  ["security_VexJustificationType", []],
  ["security_VexNotAffectedVulnAssessmentRelationship", [
    {"key":"security_impactStatement","kind":"string","required":false,"many":false},
    {"key":"security_impactStatementTime","kind":"dateTime","required":false,"many":false},
    {"key":"security_justificationType","kind":"enum","required":false,"many":false,"values":["componentNotPresent","inlineMitigationsAlreadyExist","vulnerableCodeCannotBeControlledByAdversary","vulnerableCodeNotInExecutePath","vulnerableCodeNotPresent"]},
  ]],
  ["security_VexUnderInvestigationVulnAssessmentRelationship", []],
  ["security_VexVulnAssessmentRelationship", [
    {"key":"security_statusNotes","kind":"string","required":false,"many":false},
    {"key":"security_vexVersion","kind":"string","required":false,"many":false},
  ]],
  ["security_VulnAssessmentRelationship", [
    {"key":"suppliedBy","kind":"ref","required":false,"many":false,"of":"Agent"},
    {"key":"security_assessedElement","kind":"ref","required":false,"many":false,"of":"software_SoftwareArtifact"},
    {"key":"security_modifiedTime","kind":"dateTime","required":false,"many":false},
    {"key":"security_publishedTime","kind":"dateTime","required":false,"many":false},
    {"key":"security_withdrawnTime","kind":"dateTime","required":false,"many":false},
  ]],
  ["security_Vulnerability", [
    {"key":"security_modifiedTime","kind":"dateTime","required":false,"many":false},
    {"key":"security_publishedTime","kind":"dateTime","required":false,"many":false},
    {"key":"security_withdrawnTime","kind":"dateTime","required":false,"many":false},
  ]],
  ["simplelicensing_AnyLicenseInfo", []],
  ["simplelicensing_LicenseExpression", [
    {"key":"simplelicensing_customIdToUri","kind":"object","required":false,"many":true,"of":"DictionaryEntry"},
    {"key":"simplelicensing_licenseExpression","kind":"string","required":true,"many":false},
    {"key":"simplelicensing_licenseListVersion","kind":"string","required":false,"many":false},
  ]],
  ["simplelicensing_SimpleLicensingText", [
    {"key":"simplelicensing_licenseText","kind":"string","required":true,"many":false},
  ]],
  ["software_ContentIdentifier", [
    {"key":"software_contentIdentifierType","kind":"enum","required":true,"many":false,"values":["gitoid","swhid"]},
    {"key":"software_contentIdentifierValue","kind":"uri","required":true,"many":false},
  ]],
  ["software_ContentIdentifierType", []],
  ["software_File", [
    {"key":"contentType","kind":"string","required":false,"many":false},
    {"key":"software_fileKind","kind":"enum","required":false,"many":false,"values":["directory","file"]},
  ]],
  ["software_FileKindType", []],
  ["software_Package", [
    {"key":"software_downloadLocation","kind":"uri","required":false,"many":false},
    {"key":"software_homePage","kind":"uri","required":false,"many":false},
    {"key":"software_packageUrl","kind":"uri","required":false,"many":false},
    {"key":"software_packageVersion","kind":"string","required":false,"many":false},
    {"key":"software_sourceInfo","kind":"string","required":false,"many":false},
  ]],
  ["software_Sbom", [
    {"key":"software_sbomType","kind":"enum","required":false,"many":true,"values":["analyzed","build","deployed","design","runtime","source"]},
  ]],
  ["software_SbomType", []],
  ["software_Snippet", [
    {"key":"software_byteRange","kind":"object","required":false,"many":false,"of":"PositiveIntegerRange"},
    {"key":"software_lineRange","kind":"object","required":false,"many":false,"of":"PositiveIntegerRange"},
    {"key":"software_snippetFromFile","kind":"ref","required":true,"many":false,"of":"software_File"},
  ]],
  ["software_SoftwareArtifact", [
    {"key":"software_additionalPurpose","kind":"enum","required":false,"many":true,"values":["application","archive","bom","configuration","container","data","device","deviceDriver","diskImage","documentation","evidence","executable","file","filesystemImage","firmware","framework","install","library","manifest","model","module","operatingSystem","other","patch","platform","requirement","source","specification","test"]},
    {"key":"software_attributionText","kind":"string","required":false,"many":true},
    {"key":"software_contentIdentifier","kind":"object","required":false,"many":true,"of":"software_ContentIdentifier"},
    {"key":"software_copyrightText","kind":"string","required":false,"many":false},
    {"key":"software_primaryPurpose","kind":"enum","required":false,"many":false,"values":["application","archive","bom","configuration","container","data","device","deviceDriver","diskImage","documentation","evidence","executable","file","filesystemImage","firmware","framework","install","library","manifest","model","module","operatingSystem","other","patch","platform","requirement","source","specification","test"]},
  ]],
  ["software_SoftwarePurpose", []],
];
