package main

// examTemplates: rasmiy imtihonlarga yaqin tuzilmalar. O'qituvchi savollar sonini, balini va vaqtini o'zgartira oladi.
func examTemplates() []ExamTemplate {
	return []ExamTemplate{
		{Format: FmtDTM, Title: "DTM (abituriyent)", Minutes: 180, Sections: []ExamSection{
			{ID: "s1", Title: "Ona tili va adabiyoti (majburiy)", Skill: SkBlock, Count: 10, Weight: 1.1},
			{ID: "s2", Title: "Matematika (majburiy)", Skill: SkBlock, Count: 10, Weight: 1.1},
			{ID: "s3", Title: "O'zbekiston tarixi (majburiy)", Skill: SkBlock, Count: 10, Weight: 1.1},
			{ID: "s4", Title: "1-mutaxassislik fani", Skill: SkBlock, Count: 30, Weight: 3.1},
			{ID: "s5", Title: "2-mutaxassislik fani", Skill: SkBlock, Count: 30, Weight: 2.1},
		}},
		{Format: FmtCert, Title: "Milliy sertifikat", Minutes: 150, Sections: []ExamSection{
			{ID: "s1", Title: "Yopiq savollar (1–35)", Skill: SkBlock, Count: 35, Weight: 1},
			{ID: "s2", Title: "Ochiq savollar (36–45)", Skill: SkBlock, Count: 10, Weight: 2},
		}},
		{Format: FmtIELTS, Title: "IELTS Academic", Minutes: 150, Sections: []ExamSection{
			{ID: "l1", Title: "Listening Part 1", Skill: SkListening, Count: 10, Minutes: 8},
			{ID: "l2", Title: "Listening Part 2", Skill: SkListening, Count: 10, Minutes: 7},
			{ID: "l3", Title: "Listening Part 3", Skill: SkListening, Count: 10, Minutes: 7},
			{ID: "l4", Title: "Listening Part 4", Skill: SkListening, Count: 10, Minutes: 8},
			{ID: "r1", Title: "Reading Passage 1", Skill: SkReading, Count: 13, Minutes: 20},
			{ID: "r2", Title: "Reading Passage 2", Skill: SkReading, Count: 13, Minutes: 20},
			{ID: "r3", Title: "Reading Passage 3", Skill: SkReading, Count: 14, Minutes: 20},
			{ID: "w1", Title: "Writing Task 1", Skill: SkWriting, Count: 1, Minutes: 20},
			{ID: "w2", Title: "Writing Task 2", Skill: SkWriting, Count: 1, Minutes: 40},
			{ID: "sp", Title: "Speaking", Skill: SkSpeaking},
		}},
		{Format: FmtCEFR, Title: "CEFR Multilevel", Minutes: 155, Sections: []ExamSection{
			{ID: "l1", Title: "Listening", Skill: SkListening, Count: 35, Minutes: 35},
			{ID: "r1", Title: "Reading", Skill: SkReading, Count: 35, Minutes: 60},
			{ID: "w1", Title: "Writing Task 1", Skill: SkWriting, Count: 1, Minutes: 20},
			{ID: "w2", Title: "Writing Task 2", Skill: SkWriting, Count: 1, Minutes: 40},
			{ID: "sp", Title: "Speaking", Skill: SkSpeaking},
		}},
	}
}
